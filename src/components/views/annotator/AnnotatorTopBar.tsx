import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  Download,
  Keyboard,
  Redo2,
  SlidersHorizontal,
  Undo2,
  Video,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import type { AnnotatorProjectV2 } from "../../../lib/annotator-utils";

export interface AnnotatorCourseOption {
  name: string;
  hasRules: boolean;
  checkpoints: string | number;
}

export interface AnnotatorTopBarProps {
  onBackToStudioHub?: () => void;
  onSelectStudioTool?: (
    tool: "hub" | "timer" | "compare" | "checkpoints",
  ) => void;
  courseName: string;
  setCourseName: (name: string) => void;
  courseOptions: AnnotatorCourseOption[];
  missingCoursesCount: number;
  handleAdvanceNextMissingCourse: () => void;
  jsonInputRef: React.RefObject<HTMLInputElement | null>;
  handleJsonInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  canUndo: boolean;
  canRedo: boolean;
  handleGlobalUndo: () => void;
  handleGlobalRedo: () => void;
  videoSrc: string | null;
  sourceResTag?: string;
  keyframesCount: number;
  handleFileInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenExportModal: () => void;
  onSubmitRun?: (() => void) | null;
  savedDraftAvailable: AnnotatorProjectV2 | null;
  handleRestoreDraft: () => void;
  handleDismissDraft: () => void;
  showNewVideoFramesPrompt: boolean;
  videoFilename: string;
  onStartFreshNewVideo: () => void;
  onKeepFramesNewVideo: () => void;
  // Set-once overlay & project settings popover
  showHudOverlay: boolean;
  setShowHudOverlay: React.Dispatch<React.SetStateAction<boolean>>;
  showLiveTimer: boolean;
  setShowLiveTimer: React.Dispatch<React.SetStateAction<boolean>>;
  isPortraitVideo: boolean;
  verticalSafeHud: boolean;
  setVerticalSafeHud: React.Dispatch<React.SetStateAction<boolean>>;
  defaultFreezeDuration: number;
  applyDefaultFreezeToAll: (val: number) => void;
  strokeScale: number;
  onChangeStrokeScale: (scale: number) => void;
  fps: 24 | 30 | 60;
  setFps: React.Dispatch<React.SetStateAction<24 | 30 | 60>>;
  shortcutsOpen: boolean;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const THICKNESS_OPTIONS = [
  { label: "Thin", value: 2 },
  { label: "Medium", value: 4 },
  { label: "Bold", value: 6 },
] as const;

export function AnnotatorTopBar({
  onBackToStudioHub,
  onSelectStudioTool,
  courseName,
  setCourseName,
  courseOptions,
  missingCoursesCount,
  handleAdvanceNextMissingCourse,
  jsonInputRef,
  handleJsonInputChange,
  canUndo,
  canRedo,
  handleGlobalUndo,
  handleGlobalRedo,
  videoSrc,
  keyframesCount,
  handleFileInputChange,
  onOpenExportModal,
  onSubmitRun,
  savedDraftAvailable,
  handleRestoreDraft,
  handleDismissDraft,
  showNewVideoFramesPrompt,
  videoFilename,
  onStartFreshNewVideo,
  onKeepFramesNewVideo,
  showHudOverlay,
  setShowHudOverlay,
  showLiveTimer,
  setShowLiveTimer,
  isPortraitVideo,
  verticalSafeHud,
  setVerticalSafeHud,
  defaultFreezeDuration,
  applyDefaultFreezeToAll,
  strokeScale,
  onChangeStrokeScale,
  fps,
  setFps,
  shortcutsOpen,
  setShortcutsOpen,
}: AnnotatorTopBarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const shortcutsRef = useRef<HTMLDivElement>(null);

  // Instant searchable course combobox state
  const [courseMenuOpen, setCourseMenuOpen] = useState(false);
  const [isTypingQuery, setIsTypingQuery] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const coursePickerRef = useRef<HTMLDivElement>(null);
  const courseInputRef = useRef<HTMLInputElement>(null);

  const exactCourseMatch = useMemo(() => {
    const q = courseName.trim().toLowerCase();
    if (!q) return false;
    return courseOptions.some((c) => c.name.toLowerCase() === q);
  }, [courseName, courseOptions]);

  const filteredCourses = useMemo(() => {
    const q = courseName.trim().toLowerCase();
    // When opening the menu on an already-selected course, keep full queue visible until typing
    if (!q || (!isTypingQuery && exactCourseMatch)) {
      return courseOptions;
    }
    return courseOptions.filter((c) => c.name.toLowerCase().includes(q));
  }, [courseName, courseOptions, isTypingQuery, exactCourseMatch]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setSettingsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (
        shortcutsRef.current &&
        !shortcutsRef.current.contains(e.target as Node)
      ) {
        setShortcutsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShortcutsOpen(false);
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [shortcutsOpen, setShortcutsOpen]);

  useEffect(() => {
    if (!courseMenuOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (
        coursePickerRef.current &&
        !coursePickerRef.current.contains(e.target as Node)
      ) {
        setCourseMenuOpen(false);
        setIsTypingQuery(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown);
    };
  }, [courseMenuOpen]);

  const handleSelectCourse = (name: string) => {
    setCourseName(name);
    setCourseMenuOpen(false);
    setIsTypingQuery(false);
  };

  const renderCourseCombobox = (inputId: string) => (
    <div className="relative flex-1 min-w-0">
      <input
        id={inputId}
        ref={courseInputRef}
        type="text"
        role="combobox"
        aria-expanded={courseMenuOpen}
        aria-autocomplete="list"
        aria-controls="asr-course-picker-listbox"
        aria-label="Course name"
        value={courseName}
        onFocus={() => {
          setIsTypingQuery(false);
          const activeIdx = courseOptions.findIndex(
            (c) => c.name.toLowerCase() === courseName.trim().toLowerCase(),
          );
          setHighlightedIdx(activeIdx >= 0 ? activeIdx : 0);
          setCourseMenuOpen(true);
        }}
        onChange={(e) => {
          setCourseName(e.target.value);
          setIsTypingQuery(true);
          setHighlightedIdx(0);
          setCourseMenuOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setCourseMenuOpen(false);
            setIsTypingQuery(false);
            courseInputRef.current?.blur();
            return;
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!courseMenuOpen) {
              setCourseMenuOpen(true);
              return;
            }
            if (filteredCourses.length > 0) {
              setHighlightedIdx((idx) => (idx + 1) % filteredCourses.length);
            }
            return;
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            if (filteredCourses.length > 0) {
              setHighlightedIdx(
                (idx) =>
                  (idx - 1 + filteredCourses.length) % filteredCourses.length,
              );
            }
            return;
          }
          if (e.key === "Enter" && courseMenuOpen) {
            const pick = filteredCourses[highlightedIdx];
            if (pick) {
              e.preventDefault();
              handleSelectCourse(pick.name);
            } else {
              setCourseMenuOpen(false);
            }
          }
        }}
        placeholder="Course name..."
        className={cn(
          "w-full h-11 sm:h-10 pl-3 text-base bg-zinc-900 border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 outline-none transition-colors rounded-lg",
          courseName ? "pr-24 sm:pr-14" : "pr-12 sm:pr-8",
        )}
      />

      <div className="absolute right-0.5 sm:right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
        {courseName && (
          <button
            type="button"
            aria-label="Clear course name"
            title="Clear course name"
            onClick={() => {
              setCourseName("");
              setIsTypingQuery(true);
              setHighlightedIdx(0);
              setCourseMenuOpen(true);
              courseInputRef.current?.focus();
            }}
            className="w-11 h-11 sm:w-7 sm:h-7 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
          >
            <X size={13} />
          </button>
        )}
        <button
          type="button"
          aria-label="Toggle course list"
          onClick={() => {
            setIsTypingQuery(false);
            setCourseMenuOpen((v) => !v);
          }}
          className="w-11 h-11 sm:w-7 sm:h-7 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
        >
          <ChevronDown
            size={13}
            className={cn(
              "transition-transform",
              courseMenuOpen && "rotate-180",
            )}
          />
        </button>
      </div>

      {courseMenuOpen && courseOptions.length > 0 && (
        <div
          id="asr-course-picker-listbox"
          role="listbox"
          className="absolute left-0 top-11 z-50 w-full min-w-[260px] max-w-[calc(100vw-1.5rem)] max-h-72 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 py-1 shadow-2xl divide-y divide-zinc-900"
        >
          {filteredCourses.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-zinc-400">
              Custom title{" "}
              <span className="font-semibold text-zinc-100">
                {courseName.trim()}
              </span>
            </div>
          ) : (
            filteredCourses.map((c, idx) => {
              const isCurrent =
                c.name.toLowerCase() === courseName.trim().toLowerCase();
              const isHighlighted = idx === highlightedIdx;
              const cpNum = String(c.checkpoints || "").trim();
              return (
                <button
                  key={c.name}
                  type="button"
                  role="option"
                  aria-selected={isCurrent}
                  onMouseEnter={() => setHighlightedIdx(idx)}
                  onClick={() => handleSelectCourse(c.name)}
                  className={cn(
                    "w-full px-3 py-2.5 text-left flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer",
                    isHighlighted || isCurrent
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-300 hover:bg-zinc-900/70 hover:text-white",
                  )}
                >
                  <span className="font-medium truncate">{c.name}</span>
                  <span className="shrink-0 font-mono tabular-nums text-zinc-400 whitespace-nowrap">
                    <span
                      className={
                        c.hasRules ? "text-zinc-500" : "text-zinc-200"
                      }
                    >
                      {c.hasRules ? "Rules" : "Missing"}
                    </span>
                    {cpNum ? ` · ${cpNum} CP` : ""}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      <header
        ref={coursePickerRef}
        className="pt-[var(--safe-top)] border-b border-zinc-800 bg-zinc-950 text-zinc-100 shrink-0"
      >
        <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 overflow-hidden">
            {onBackToStudioHub ? (
              <button
                type="button"
                onClick={onBackToStudioHub}
                title="Back to ASR Video Lab"
                aria-label="Back to ASR Video Lab"
                className="min-w-[44px] min-h-[44px] -ml-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft size={18} />
              </button>
            ) : (
              <Link
                to="/"
                title="Back to APEX SPEED RUN"
                aria-label="Back to APEX SPEED RUN"
                className="min-w-[44px] min-h-[44px] -ml-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 inline-flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft size={18} />
              </Link>
            )}

            <button
              type="button"
              onClick={() => {
                if (onSelectStudioTool) onSelectStudioTool("hub");
                else if (onBackToStudioHub) onBackToStudioHub();
              }}
              className="font-display text-sm sm:text-base font-bold tracking-tight text-white truncate cursor-pointer hover:text-zinc-200 transition-colors"
            >
              ASR Video Lab
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2 min-w-[220px] max-w-[380px] flex-1 mx-2">
            {renderCourseCombobox("asr-course-input-desktop")}
            {missingCoursesCount > 0 && (
              <button
                type="button"
                onClick={handleAdvanceNextMissingCourse}
                title="Queue next course missing a rules video"
                className="inline-flex items-center gap-1.5 px-3 h-10 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Next</span>
                <span className="font-mono tabular-nums text-zinc-500">
                  {missingCoursesCount}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleJsonInputChange}
            />

            {videoSrc && (
              <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-11 sm:h-9">
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={handleGlobalUndo}
                  title="Undo (Cmd/Ctrl+Z)"
                  aria-label="Undo"
                  className="w-11 sm:w-9 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center transition-colors"
                >
                  <Undo2 size={14} />
                </button>
                <button
                  type="button"
                  disabled={!canRedo}
                  onClick={handleGlobalRedo}
                  title="Redo (Cmd/Ctrl+Shift+Z)"
                  aria-label="Redo"
                  className="w-11 sm:w-9 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center border-l border-zinc-800 transition-colors"
                >
                  <Redo2 size={14} />
                </button>
              </div>
            )}

            <div ref={shortcutsRef} className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setShortcutsOpen((v) => !v)}
                aria-expanded={shortcutsOpen}
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
                className={cn(
                  "inline-flex items-center justify-center w-9 h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer",
                  shortcutsOpen
                    ? "border-white bg-zinc-800 text-white"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                )}
              >
                <Keyboard size={14} />
              </button>

              {shortcutsOpen && (
                <div className="fixed left-3 right-3 top-[calc(3.5rem+var(--safe-top,0px)+0.25rem)] z-50 w-auto max-w-[20rem] ml-auto lg:absolute lg:left-auto lg:right-0 lg:top-11 lg:ml-0 lg:w-80 lg:max-w-none rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 shadow-2xl flex flex-col gap-2.5 text-xs text-zinc-200">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">Shortcuts</span>
                    <span className="font-mono text-zinc-500">?</span>
                  </div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 items-center text-zinc-300">
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      1–8
                    </kbd>
                    <span>Start/Stop, L/R, Over/Under, Zone, Arrow</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      Space
                    </kbd>
                    <span>Play / Pause</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      P
                    </kbd>
                    <span>Replay pause</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      ← / →
                    </kbd>
                    <span>Step ±1f (Shift ±5f)</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      , / .
                    </kbd>
                    <span>Nudge checkpoint ±1f</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      [ / ]
                    </kbd>
                    <span>Prev / next checkpoint</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      S
                    </kbd>
                    <span>Cycle speed</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      E
                    </kbd>
                    <span>Eraser (Alt restore, M mode)</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      X
                    </kbd>
                    <span>Flip line rule</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      I / O
                    </kbd>
                    <span>Set trim In / Out</span>
                    <kbd className="font-mono text-white bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-center">
                      G
                    </kbd>
                    <span>Toggle magnifier</span>
                  </div>
                </div>
              )}
            </div>

            {videoSrc && (
              <div ref={popoverRef} className="relative">
                <button
                  type="button"
                  onClick={() => setSettingsOpen((v) => !v)}
                  aria-expanded={settingsOpen}
                  aria-label="Settings"
                  title="Settings"
                  className={cn(
                    "inline-flex items-center justify-center gap-1.5 w-11 sm:w-auto sm:px-3 h-11 sm:h-9 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
                    settingsOpen
                      ? "border-white bg-zinc-800 text-white"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                  )}
                >
                  <SlidersHorizontal size={13} />
                  <span className="hidden sm:inline">Settings</span>
                </button>

                {settingsOpen && (
                  <div className="fixed left-3 right-3 top-[calc(3.5rem+var(--safe-top,0px)+0.25rem)] z-50 w-auto max-w-[18rem] ml-auto lg:absolute lg:left-auto lg:right-0 lg:top-11 lg:ml-0 lg:w-72 lg:max-w-none rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 shadow-2xl flex flex-col gap-3 text-xs text-zinc-200">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300">Labels</span>
                      <button
                        type="button"
                        onClick={() => setShowHudOverlay((v) => !v)}
                        className={cn(
                          "px-2.5 h-7 rounded-md border font-medium cursor-pointer transition-colors whitespace-nowrap",
                          showHudOverlay
                            ? "bg-white text-zinc-950 border-white font-semibold"
                            : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200",
                        )}
                      >
                        {showHudOverlay ? "On" : "Off"}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300">Timer</span>
                      <button
                        type="button"
                        onClick={() => setShowLiveTimer((v) => !v)}
                        className={cn(
                          "px-2.5 h-7 rounded-md border font-medium cursor-pointer transition-colors whitespace-nowrap",
                          showLiveTimer
                            ? "bg-white text-zinc-950 border-white font-semibold"
                            : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200",
                        )}
                      >
                        {showLiveTimer ? "On" : "Off"}
                      </button>
                    </div>

                    {isPortraitVideo && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-300">Safe area</span>
                        <button
                          type="button"
                          onClick={() => setVerticalSafeHud((v) => !v)}
                          className={cn(
                            "px-2.5 h-7 rounded-md border font-medium cursor-pointer transition-colors whitespace-nowrap",
                            verticalSafeHud
                              ? "bg-white text-zinc-950 border-white font-semibold"
                              : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200",
                          )}
                        >
                          {verticalSafeHud ? "On" : "Off"}
                        </button>
                      </div>
                    )}

                    <div className="h-px bg-zinc-800" />

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300">Pause</span>
                      <div className="flex rounded-md border border-zinc-800 bg-zinc-900 overflow-hidden font-mono tabular-nums">
                        {[0.66, 1.0, 1.5].map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => applyDefaultFreezeToAll(val)}
                            className={cn(
                              "px-2 h-7 cursor-pointer transition-colors",
                              Math.abs(defaultFreezeDuration - val) < 0.01
                                ? "bg-white text-zinc-950 font-semibold"
                                : "text-zinc-400 hover:text-white",
                            )}
                          >
                            {val.toFixed(2)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300">Line</span>
                      <div className="flex rounded-md border border-zinc-800 bg-zinc-900 overflow-hidden">
                        {THICKNESS_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => onChangeStrokeScale(opt.value)}
                            className={cn(
                              "px-2.5 h-7 cursor-pointer transition-colors whitespace-nowrap",
                              strokeScale === opt.value
                                ? "bg-white text-zinc-950 font-semibold"
                                : "text-zinc-400 hover:text-white",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300">FPS</span>
                      <div className="flex rounded-md border border-zinc-800 bg-zinc-900 overflow-hidden font-mono tabular-nums">
                        {([24, 30, 60] as const).map((rate) => (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => setFps(rate)}
                            className={cn(
                              "px-2.5 h-7 cursor-pointer transition-colors",
                              fps === rate
                                ? "bg-white text-zinc-950 font-semibold"
                                : "text-zinc-400 hover:text-white",
                            )}
                          >
                            {rate}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {videoSrc && (
              <>
                <label
                  title="Replace video"
                  aria-label="Replace video"
                  className="inline-flex items-center justify-center gap-1.5 w-11 sm:w-auto sm:px-3 h-11 sm:h-9 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-200 hover:text-white hover:border-zinc-600 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Video size={14} />
                  <span className="hidden sm:inline">Replace</span>
                  <input
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm,video/*"
                    className="hidden"
                    onChange={handleFileInputChange}
                  />
                </label>

                {onSubmitRun && (
                  <button
                    type="button"
                    onClick={onSubmitRun}
                    className="inline-flex items-center gap-1 px-2.5 sm:px-3 h-11 sm:h-9 rounded-lg border border-orange-500/50 bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 hover:text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span className="sm:hidden">Submit →</span>
                    <span className="hidden sm:inline">Submit Run →</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={keyframesCount === 0}
                  onClick={onOpenExportModal}
                  className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 h-11 sm:h-9 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download size={14} className="hidden sm:inline" />
                  <span>Export</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Mobile/Tablet full-width course combobox row — zero collision */}
        <div className="md:hidden px-3 pb-2.5">
          {renderCourseCombobox("asr-course-input-mobile")}
        </div>
      </header>

      {videoSrc && savedDraftAvailable && keyframesCount === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-zinc-800 bg-zinc-900 text-xs text-zinc-200 shrink-0">
          <span>
            Saved draft found for{" "}
            <strong className="font-semibold text-white">
              {savedDraftAvailable.courseName ||
                savedDraftAvailable.sourceFilename}
            </strong>{" "}
            ({savedDraftAvailable.keyframes.length} checkpoints).
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRestoreDraft}
              className="px-3 h-8 rounded-lg bg-white text-zinc-950 font-semibold hover:bg-zinc-200 cursor-pointer"
            >
              Apply draft
            </button>
            <button
              type="button"
              onClick={handleDismissDraft}
              className="px-2.5 h-8 rounded-lg border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {showNewVideoFramesPrompt && keyframesCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-zinc-800 bg-zinc-900 text-xs text-zinc-200 shrink-0">
          <span>
            Loaded <span className="font-mono">{videoFilename}</span>. Clear{" "}
            {keyframesCount} checkpoints from the previous clip, or keep them?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onStartFreshNewVideo}
              className="px-3 h-8 rounded-lg bg-white text-zinc-950 font-semibold hover:bg-zinc-200 cursor-pointer"
            >
              Start fresh
            </button>
            <button
              type="button"
              onClick={onKeepFramesNewVideo}
              className="px-2.5 h-8 rounded-lg border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
            >
              Keep checkpoints
            </button>
          </div>
        </div>
      )}
    </>
  );
}
