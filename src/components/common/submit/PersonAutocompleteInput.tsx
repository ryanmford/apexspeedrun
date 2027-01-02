import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Plus, X } from "lucide-react";
import {
  cn,
  normalizeForSearch,
  normalizeName,
  splitNameList,
} from "../../../lib/asr-utils";
import {
  rankPersonMatch,
  type PersonSuggestion,
} from "../../../lib/submit-geo";

interface PersonAutocompleteInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onSelectPerson?: (person: PersonSuggestion) => void;
  people: ReadonlyArray<PersonSuggestion>;
  placeholder: string;
  ariaLabel: string;
  multi?: boolean;
  isDark: boolean;
  inputCls: string;
  className?: string;
  showClear?: boolean;
  dropdownPlacement?: "bottom" | "top";
}

function parseCommittedNames(value: string, multi: boolean): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (!multi) return [trimmed];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of splitNameList(trimmed)) {
    const clean = part.trim();
    const key = normalizeName(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function PersonAutocompleteInput({
  id,
  value,
  onChange,
  onSelectPerson,
  people,
  placeholder,
  ariaLabel,
  multi = false,
  isDark,
  inputCls,
  className,
  dropdownPlacement = "bottom",
}: PersonAutocompleteInputProps) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isSingleEditing, setIsSingleEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const draftRef = useRef("");
  const pointerInMenuRef = useRef(false);

  const selectedNames = useMemo(
    () => parseCommittedNames(value, multi),
    [value, multi],
  );

  const selectedKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!multi && isSingleEditing) return keys;
    for (const name of selectedNames) {
      const k = normalizeName(name);
      if (k) keys.add(k);
    }
    return keys;
  }, [selectedNames, multi, isSingleEditing]);

  const personByKey = useMemo(() => {
    const map = new Map<string, PersonSuggestion>();
    for (const p of people) {
      if (p.key && !map.has(p.key)) {
        map.set(p.key, p);
      }
    }
    return map;
  }, [people]);

  const isLockedSingle = !multi && selectedNames.length >= 1 && !isSingleEditing;

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    if (!multi && selectedNames.length === 0 && isSingleEditing) {
      setIsSingleEditing(false);
    }
  }, [multi, selectedNames.length, isSingleEditing]);

  useEffect(() => {
    if (isLockedSingle && draft) {
      setDraft("");
      setOpen(false);
      setActiveIndex(-1);
    }
  }, [isLockedSingle, draft]);

  const trimmedDraft = draft.trim();
  const normalizedDraftKey = useMemo(
    () => normalizeName(trimmedDraft),
    [trimmedDraft],
  );

  const exactMatchedPerson = useMemo(() => {
    if (!normalizedDraftKey) return undefined;
    return personByKey.get(normalizedDraftKey);
  }, [normalizedDraftKey, personByKey]);

  const matches = useMemo<PersonSuggestion[]>(() => {
    const q = normalizeForSearch(trimmedDraft);
    if (q.length < 2) return [];

    return people
      .filter(
        (p) =>
          !selectedKeys.has(p.key) &&
          (p.searchKey || normalizeForSearch(p.name)).includes(q),
      )
      .sort((a, b) => {
        const rel = rankPersonMatch(a.name, q) - rankPersonMatch(b.name, q);
        if (rel !== 0) return rel;
        return (b.weight || 0) - (a.weight || 0);
      })
      .slice(0, 5);
  }, [trimmedDraft, selectedKeys, people]);

  const alreadySelected = Boolean(
    normalizedDraftKey && selectedKeys.has(normalizedDraftKey),
  );

  const showAddCustomOption = Boolean(
    trimmedDraft.length >= 2 &&
      !alreadySelected &&
      !matches.some((p) => p.key === normalizedDraftKey),
  );

  const totalOptions = matches.length + (showAddCustomOption ? 1 : 0);

  useEffect(() => {
    setActiveIndex(-1);
  }, [totalOptions, trimmedDraft]);

  const commitPersonOrName = (rawName: string, matchedPerson?: PersonSuggestion) => {
    if (multi && !matchedPerson) {
      const multiParts = splitNameList(rawName);
      if (multiParts.length > 1) {
        const seen = new Set(selectedKeys);
        const toAdd: string[] = [];
        for (const p of multiParts) {
          const cleanPart = p.replace(/[,\n&/;+|]+/g, " ").replace(/\s+/g, " ").trim();
          const partKey = normalizeName(cleanPart);
          if (!cleanPart || !partKey || seen.has(partKey)) continue;
          seen.add(partKey);
          const resolved = personByKey.get(partKey);
          toAdd.push(resolved?.name || cleanPart);
          if (resolved) onSelectPerson?.(resolved);
        }
        if (toAdd.length > 0) {
          onChange([...selectedNames, ...toAdd].join(", "));
        }
        setIsSingleEditing(false);
        draftRef.current = "";
        setDraft("");
        setOpen(false);
        setActiveIndex(-1);
        return;
      }
    }

    const clean = (matchedPerson?.name || rawName)
      .replace(/[,\n&/;+|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const key = normalizeName(clean);
    if (!clean || !key) {
      setDraft("");
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    const resolvedPerson = matchedPerson || personByKey.get(key);
    const canonicalName = resolvedPerson?.name || clean;

    if (multi) {
      if (!selectedKeys.has(key)) {
        onChange([...selectedNames, canonicalName].join(", "));
      }
    } else {
      onChange(canonicalName);
    }

    if (resolvedPerson) {
      onSelectPerson?.(resolvedPerson);
    }

    setIsSingleEditing(false);
    draftRef.current = "";
    setDraft("");
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleRemove = (indexToRemove: number) => {
    if (multi) {
      const next = selectedNames.filter((_, idx) => idx !== indexToRemove);
      onChange(next.join(", "));
    } else {
      setIsSingleEditing(false);
      onChange("");
      draftRef.current = "";
      setDraft("");
      setOpen(true);
      setActiveIndex(-1);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  };

  const showDropdown = !isLockedSingle && open && totalOptions > 0;
  const listboxId = `${id}-listbox`;

  return (
    <div className={cn("relative space-y-1.5", className)}>
      {selectedNames.length > 0 && (multi || isLockedSingle) && (
        <div className="space-y-1.5">
          {selectedNames.map((name, idx) => {
            const matched = personByKey.get(normalizeName(name));
            return (
              <div
                key={`${normalizeName(name)}-${idx}`}
                className={cn(
                  "min-h-[44px] w-full rounded-xl border px-3 py-1.5 flex items-center justify-between gap-2",
                  isDark
                    ? "bg-orange-500/10 border-orange-500/30 text-zinc-100"
                    : "bg-orange-50 border-orange-200 text-zinc-900",
                )}
              >
                {isLockedSingle ? (
                  <button
                    id={id}
                    type="button"
                    onClick={() => {
                      setIsSingleEditing(true);
                      draftRef.current = name;
                      setDraft(name);
                      setOpen(true);
                      setActiveIndex(-1);
                      window.requestAnimationFrame(() => {
                        inputRef.current?.focus();
                        inputRef.current?.select();
                      });
                    }}
                    aria-label={`${ariaLabel}: ${name} (tap to edit)`}
                    className="min-w-0 flex-1 min-h-[36px] flex items-center gap-1.5 text-left rounded-lg cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    {matched?.flag && (
                      <span
                        className="shrink-0 text-sm leading-none"
                        aria-hidden="true"
                      >
                        {matched.flag}
                      </span>
                    )}
                    <span className="font-semibold text-sm truncate">{name}</span>
                    <Pencil
                      size={12}
                      className="shrink-0 opacity-45"
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <div className="min-w-0 flex items-center gap-1.5">
                    {matched?.flag && (
                      <span
                        className="shrink-0 text-sm leading-none"
                        aria-hidden="true"
                      >
                        {matched.flag}
                      </span>
                    )}
                    <span className="font-semibold text-sm truncate">{name}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleRemove(idx)}
                  aria-label={`Remove ${name}`}
                  className={cn(
                    "min-w-[38px] min-h-[38px] -mr-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shrink-0",
                    isDark
                      ? "text-zinc-400 hover:text-white hover:bg-white/10"
                      : "text-zinc-500 hover:text-zinc-900 hover:bg-black/5",
                  )}
                >
                  <X size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {!isLockedSingle && (
        <div className="relative">
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls={showDropdown ? listboxId : undefined}
            aria-activedescendant={
              showDropdown && activeIndex >= 0
                ? `${id}-opt-${activeIndex}`
                : undefined
            }
            aria-autocomplete="list"
            value={draft}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              if (pointerInMenuRef.current) {
                pointerInMenuRef.current = false;
                return;
              }
              setOpen(false);
              setActiveIndex(-1);
              const pending = draftRef.current.trim();
              if (pending.length >= 2) {
                commitPersonOrName(pending);
              } else if (isSingleEditing) {
                setIsSingleEditing(false);
                draftRef.current = "";
                setDraft("");
              }
            }}
            onChange={(e) => {
              const next = e.target.value;
              if (multi && /[,\n&/;+|]/.test(next)) {
                const parts = next.split(/[,\n&/;+|]/);
                const last = parts.pop() || "";
                const toAdd: string[] = [];
                const seen = new Set(selectedKeys);
                for (const segment of parts) {
                  for (const p of splitNameList(segment)) {
                    const clean = p.trim();
                    const key = normalizeName(clean);
                    if (!clean || !key || seen.has(key)) continue;
                    seen.add(key);
                    const resolved = personByKey.get(key);
                    toAdd.push(resolved?.name || clean);
                    if (resolved) onSelectPerson?.(resolved);
                  }
                }
                if (toAdd.length > 0) {
                  onChange([...selectedNames, ...toAdd].join(", "));
                }
                draftRef.current = last.trimStart();
                setDraft(last.trimStart());
                setOpen(true);
                return;
              }
              draftRef.current = next;
              setDraft(next);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && showDropdown) {
                e.preventDefault();
                setActiveIndex((prev) => (prev + 1) % totalOptions);
              } else if (e.key === "ArrowUp" && showDropdown) {
                e.preventDefault();
                setActiveIndex((prev) =>
                  prev <= 0 ? totalOptions - 1 : prev - 1,
                );
              } else if (e.key === "Enter") {
                if (trimmedDraft.length > 0) {
                  e.preventDefault();
                  if (activeIndex >= 0 && activeIndex < matches.length) {
                    commitPersonOrName(
                      matches[activeIndex].name,
                      matches[activeIndex],
                    );
                  } else if (exactMatchedPerson && !alreadySelected) {
                    commitPersonOrName(
                      exactMatchedPerson.name,
                      exactMatchedPerson,
                    );
                  } else if (trimmedDraft.length >= 2) {
                    commitPersonOrName(trimmedDraft);
                  }
                }
              } else if (e.key === "Escape" && (showDropdown || isSingleEditing)) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
                setActiveIndex(-1);
                if (isSingleEditing) {
                  setIsSingleEditing(false);
                  draftRef.current = "";
                  setDraft("");
                }
              }
            }}
            placeholder={
              multi && selectedNames.length > 0 ? "Add another..." : placeholder
            }
            aria-label={ariaLabel}
            autoComplete="off"
            className={
              draft.length > 0
                ? cn(inputCls.replace(/\bpx-\S+\b/g, ""), "pl-3.5 pr-11")
                : inputCls
            }
          />

          {draft.length > 0 && (
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                draftRef.current = "";
                setDraft("");
                setActiveIndex(-1);
                inputRef.current?.focus();
              }}
              aria-label={`Clear ${ariaLabel}`}
              className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center opacity-55 hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 rounded-lg"
            >
              <X size={15} />
            </button>
          )}

          {showDropdown && (
            <div
              id={listboxId}
              role="listbox"
              onPointerDown={() => {
                pointerInMenuRef.current = true;
              }}
              onMouseDown={(e) => {
                e.preventDefault();
                pointerInMenuRef.current = true;
              }}
              className={cn(
                "absolute left-0 right-0 z-40 max-h-44 overflow-y-auto rounded-xl border divide-y shadow-2xl",
                dropdownPlacement === "top" ? "bottom-full mb-1" : "top-full mt-1",
                isDark
                  ? "bg-zinc-950 border-white/[0.12] divide-white/[0.06] text-zinc-100"
                  : "bg-white border-black/[0.12] divide-black/[0.06] text-zinc-900",
              )}
            >
              {matches.map((p, idx) => (
                <button
                  key={p.key}
                  id={`${id}-opt-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={idx === activeIndex}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pointerInMenuRef.current = true;
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    pointerInMenuRef.current = false;
                    commitPersonOrName(p.name, p);
                  }}
                  className={cn(
                    "w-full min-h-[44px] px-3 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors",
                    idx === activeIndex
                      ? isDark
                        ? "bg-orange-500/15"
                        : "bg-orange-50"
                      : isDark
                        ? "hover:bg-white/[0.05]"
                        : "hover:bg-black/[0.03]",
                  )}
                >
                  <span className="font-semibold text-xs sm:text-sm truncate">
                    {p.flag ? `${p.flag} ` : ""}
                    {p.name}
                  </span>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider opacity-65 shrink-0 tabular-nums">
                    {p.subtitle}
                  </span>
                </button>
              ))}

              {showAddCustomOption && (
                <button
                  id={`${id}-opt-${matches.length}`}
                  type="button"
                  role="option"
                  aria-selected={activeIndex === matches.length}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pointerInMenuRef.current = true;
                  }}
                  onMouseEnter={() => setActiveIndex(matches.length)}
                  onClick={() => {
                    pointerInMenuRef.current = false;
                    commitPersonOrName(trimmedDraft);
                  }}
                  className={cn(
                    "w-full min-h-[44px] px-3 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors",
                    activeIndex === matches.length
                      ? isDark
                        ? "bg-orange-500/15"
                        : "bg-orange-50"
                      : isDark
                        ? "hover:bg-white/[0.05]"
                        : "hover:bg-black/[0.03]",
                  )}
                >
                  <span className="min-w-0 inline-flex items-center gap-1.5 font-semibold text-xs sm:text-sm overflow-hidden">
                    <Plus size={14} className="text-orange-500 shrink-0" />
                    <span className="truncate">Add &ldquo;{trimmedDraft}&rdquo;</span>
                  </span>
                  <span className="font-mono text-[10px] font-black uppercase tracking-wider text-orange-500 shrink-0">
                    New
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
