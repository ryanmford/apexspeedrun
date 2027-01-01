import { useEffect, useId, useRef, type RefObject } from "react";

/**
 * Global LIFO modal stack so only the top-most open modal responds to Escape,
 * background `#root` is isolated via `aria-hidden` + `inert`, and document.body
 * scroll lock is cleanly reference-counted.
 */
export type ModalTopChrome = "dark" | "inspector" | "scrim";

interface ModalEntry {
  id: string;
  allowGlobalSearch: boolean;
  topChrome: ModalTopChrome;
}

const modalStack: ModalEntry[] = [];
const modalStackListeners = new Set<() => void>();

function notifyModalStackListeners() {
  for (const listener of modalStackListeners) {
    listener();
  }
}
let savedBodyOverflow: string | null = null;
let savedBodyPaddingRight: string | null = null;
let savedBodyPosition: string | null = null;
let savedBodyTop: string | null = null;
let savedBodyLeft: string | null = null;
let savedBodyRight: string | null = null;
let savedBodyWidth: string | null = null;
let savedScrollY = 0;
let usedFixedScrollLock = false;
let savedRootAriaHidden: string | null = null;
let savedRootInert = false;
let appliedRootInert = false;

function isIOSWebKit(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iP(ad|hone|od)/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isElementVisible(el: HTMLElement): boolean {
  return el.offsetParent !== null || el.getClientRects().length > 0;
}

function setBackgroundRootInert(
  isInert: boolean,
  container?: HTMLElement | null,
) {
  if (typeof document === "undefined") return;
  const rootEl = document.getElementById("root") as
    | (HTMLElement & { inert?: boolean })
    | null;
  if (!rootEl) return;

  if (isInert) {
    if (appliedRootInert) return;
    // Never mark `#root` inert if the dialog itself is mounted inside `#root`
    if (container && rootEl.contains(container)) return;
    savedRootAriaHidden = rootEl.getAttribute("aria-hidden");
    savedRootInert = Boolean(rootEl.inert);
    rootEl.setAttribute("aria-hidden", "true");
    try {
      rootEl.inert = true;
    } catch {
      // ignore environments without inert setter support
    }
    appliedRootInert = true;
  } else {
    if (!appliedRootInert) return;
    if (savedRootAriaHidden === null) {
      rootEl.removeAttribute("aria-hidden");
    } else {
      rootEl.setAttribute("aria-hidden", savedRootAriaHidden);
    }
    try {
      rootEl.inert = savedRootInert;
    } catch {
      // ignore environments without inert setter support
    }
    savedRootAriaHidden = null;
    savedRootInert = false;
    appliedRootInert = false;
  }
}

function pushModal(
  id: string,
  allowGlobalSearch: boolean,
  topChrome: ModalTopChrome,
  container?: HTMLElement | null,
) {
  const prevTop = modalStack.length > 0 ? modalStack[modalStack.length - 1] : null;
  const prevLen = modalStack.length;
  const existingIdx = modalStack.findIndex((m) => m.id === id);
  if (existingIdx !== -1) modalStack.splice(existingIdx, 1);
  if (modalStack.length === 0 && typeof document !== "undefined") {
    savedBodyOverflow = document.body.style.overflow;
    savedBodyPaddingRight = document.body.style.paddingRight;
    document.documentElement.setAttribute("data-modal-lock", "true");
    setBackgroundRootInert(true, container);

    if (isIOSWebKit() && typeof window !== "undefined") {
      usedFixedScrollLock = true;
      savedScrollY = window.scrollY || window.pageYOffset || 0;
      savedBodyPosition = document.body.style.position;
      savedBodyTop = document.body.style.top;
      savedBodyLeft = document.body.style.left;
      savedBodyRight = document.body.style.right;
      savedBodyWidth = document.body.style.width;
      document.body.style.position = "fixed";
      document.body.style.top = `-${savedScrollY}px`;
      document.body.style.left = "0";
      document.body.style.right = "0";
      document.body.style.width = "100%";
      document.body.style.overflow = "hidden";
    } else {
      usedFixedScrollLock = false;
      const scrollbarWidth =
        typeof window !== "undefined"
          ? Math.max(0, window.innerWidth - document.documentElement.clientWidth)
          : 0;
      if (scrollbarWidth > 0) {
        const computedPadding =
          parseFloat(window.getComputedStyle(document.body).paddingRight) || 0;
        document.body.style.paddingRight = `${computedPadding + scrollbarWidth}px`;
        document.documentElement.style.setProperty(
          "--asr-scrollbar-comp",
          `${scrollbarWidth}px`,
        );
      }
      document.body.style.overflow = "hidden";
    }
  }
  modalStack.push({ id, allowGlobalSearch, topChrome });
  const nextTop = modalStack[modalStack.length - 1];
  if (
    prevLen !== modalStack.length ||
    prevTop?.id !== nextTop?.id ||
    prevTop?.topChrome !== nextTop?.topChrome
  ) {
    notifyModalStackListeners();
  }
}

function popModal(id: string) {
  const prevTop = modalStack.length > 0 ? modalStack[modalStack.length - 1] : null;
  const prevLen = modalStack.length;
  const idx = modalStack.findIndex((m) => m.id === id);
  if (idx !== -1) modalStack.splice(idx, 1);
  if (modalStack.length === 0 && typeof document !== "undefined") {
    setBackgroundRootInert(false);
    document.documentElement.removeAttribute("data-modal-lock");
    document.body.style.overflow = savedBodyOverflow ?? "";
    document.body.style.paddingRight = savedBodyPaddingRight ?? "";
    document.documentElement.style.removeProperty("--asr-scrollbar-comp");
    if (usedFixedScrollLock) {
      document.body.style.position = savedBodyPosition ?? "";
      document.body.style.top = savedBodyTop ?? "";
      document.body.style.left = savedBodyLeft ?? "";
      document.body.style.right = savedBodyRight ?? "";
      document.body.style.width = savedBodyWidth ?? "";
      if (typeof window !== "undefined") {
        window.scrollTo(0, savedScrollY);
      }
      usedFixedScrollLock = false;
      savedBodyPosition = null;
      savedBodyTop = null;
      savedBodyLeft = null;
      savedBodyRight = null;
      savedBodyWidth = null;
      savedScrollY = 0;
    }
    savedBodyOverflow = null;
    savedBodyPaddingRight = null;
  }
  const nextTop = modalStack.length > 0 ? modalStack[modalStack.length - 1] : null;
  if (
    prevLen !== modalStack.length ||
    prevTop?.id !== nextTop?.id ||
    prevTop?.topChrome !== nextTop?.topChrome
  ) {
    notifyModalStackListeners();
  }
}

function isTopModal(id: string): boolean {
  return modalStack.length > 0 && modalStack[modalStack.length - 1].id === id;
}

export function hasActiveModal(): boolean {
  return modalStack.length > 0;
}

export function getTopModalChrome(): ModalTopChrome | null {
  return modalStack.length > 0
    ? modalStack[modalStack.length - 1].topChrome
    : null;
}

export function subscribeModalStack(listener: () => void): () => void {
  modalStackListeners.add(listener);
  return () => {
    modalStackListeners.delete(listener);
  };
}

export function hasBlockingModalForSearch(): boolean {
  return modalStack.some((m) => !m.allowGlobalSearch);
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type ModalHistorySlotKind =
  | "shell"
  | "video"
  | "inspector"
  | "lightbox";

const HISTORY_SLOT_STATE_KEYS: Record<ModalHistorySlotKind, string> = {
  shell: "__asrModalToken",
  video: "__asrVideoModalToken",
  inspector: "__asrInspectorModalToken",
  lightbox: "__asrLightboxModalToken",
};

let modalTokenSeq = 0;
const activeHistoryTokens = new Map<string, ModalHistorySlotKind>();
const consumedHistoryTokens = new Set<string>();
const pendingReleasedTokenByKind: Record<ModalHistorySlotKind, string | null> = {
  shell: null,
  video: null,
  inspector: null,
  lightbox: null,
};

function readHistoryToken(stateKey: string): string | null {
  if (typeof window === "undefined") return null;
  const val = (window.history.state as Record<string, unknown> | null)?.[stateKey];
  return typeof val === "string" && val.length > 0 ? val : null;
}

/**
 * Marks an active synthetic modal history slot as consumed when handing off
 * directly to a React Router navigation so callers can pass `{ replace: true }`
 * and prevent modal unmount cleanup from calling `window.history.back()`.
 */
export function consumeModalHistorySlotForNavigation(
  kind?: ModalHistorySlotKind,
): boolean {
  if (typeof window === "undefined" || !window.history?.state) return false;
  const state = window.history.state as Record<string, unknown>;
  const kindsToCheck: ModalHistorySlotKind[] = kind
    ? [kind]
    : ["lightbox", "video", "shell", "inspector"];

  let consumed = false;
  for (const k of kindsToCheck) {
    const key = HISTORY_SLOT_STATE_KEYS[k];
    const token = state[key];
    if (
      typeof token === "string" &&
      token.length > 0 &&
      !consumedHistoryTokens.has(token)
    ) {
      consumedHistoryTokens.add(token);
      activeHistoryTokens.delete(token);
      if (pendingReleasedTokenByKind[k] === token) {
        pendingReleasedTokenByKind[k] = null;
      }
      consumed = true;
    }
  }
  return consumed;
}

export function useModalBehavior(
  isOpen: boolean,
  onClose: () => void,
  containerRef?: RefObject<HTMLElement | null>,
  options?: {
    allowGlobalSearch?: boolean;
    enableBackClose?: boolean;
    preventDismiss?: boolean;
    onPreventedDismiss?: () => void;
    historySlotKind?: ModalHistorySlotKind;
    coldEntryBaseUrl?: string | null;
    topChrome?: ModalTopChrome;
  },
) {
  const id = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const preventDismissRef = useRef(Boolean(options?.preventDismiss));
  preventDismissRef.current = Boolean(options?.preventDismiss);
  const onPreventedDismissRef = useRef(options?.onPreventedDismiss);
  onPreventedDismissRef.current = options?.onPreventedDismiss;
  const allowGlobalSearch = Boolean(options?.allowGlobalSearch);
  const enableBackClose = Boolean(options?.enableBackClose);
  const historySlotKind: ModalHistorySlotKind =
    options?.historySlotKind || "shell";
  const topChrome: ModalTopChrome =
    options?.topChrome ||
    (historySlotKind === "video"
      ? "dark"
      : historySlotKind === "inspector"
        ? "inspector"
        : "scrim");
  const coldEntryBaseUrl = options?.coldEntryBaseUrl ?? null;

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused =
      typeof document !== "undefined"
        ? (document.activeElement as HTMLElement | null)
        : null;

    pushModal(id, allowGlobalSearch, topChrome, containerRef?.current);

    const tokenStateKey = HISTORY_SLOT_STATE_KEYS[historySlotKind];
    let stateToken: string | null = null;
    let closedViaPopState = false;
    let listenColdReloadPopState = false;
    if (
      enableBackClose &&
      typeof window !== "undefined" &&
      typeof window.history?.pushState === "function"
    ) {
      if (historySlotKind === "inspector" && coldEntryBaseUrl) {
        const rawCurrent = window.history.state;
        const currentRec =
          rawCurrent && typeof rawCurrent === "object"
            ? (rawCurrent as Record<string, unknown>)
            : {};
        if (currentRec.__asrColdChild === true) {
          // Reloaded on an already-synthesized cold deep-link child entry:
          // Entry 0 (coldEntryBaseUrl) is already underneath in session history, so never double-push.
          listenColdReloadPopState = true;
        } else if (typeof window.history?.replaceState === "function") {
          stateToken = `asr-${historySlotKind}-${++modalTokenSeq}`;
          try {
            const currentFullUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
            const origIdx = typeof currentRec.idx === "number" ? currentRec.idx : 0;
            window.history.replaceState(
              {
                usr: {},
                key: `cold-base-${modalTokenSeq}`,
                idx: origIdx,
                __asrColdEntryBase: true,
              },
              "",
              coldEntryBaseUrl,
            );
            const childState: Record<string, unknown> = {
              ...currentRec,
              idx: origIdx + 1,
              __asrColdChild: true,
              [tokenStateKey]: stateToken,
            };
            delete childState.__asrColdEntryBase;
            pendingReleasedTokenByKind[historySlotKind] = null;
            window.history.pushState(childState, "", currentFullUrl);
            activeHistoryTokens.set(stateToken, historySlotKind);
          } catch {
            stateToken = null;
          }
        }
      } else {
        // Symmetric StrictMode/remount slot reclamation: if a previous unmount queued a microtask
        // history.back() for the exact same slot kind on the active entry, reclaim it without pushing twice.
        const pendingToken = pendingReleasedTokenByKind[historySlotKind];
        if (pendingToken && readHistoryToken(tokenStateKey) === pendingToken) {
          pendingReleasedTokenByKind[historySlotKind] = null;
          stateToken = pendingToken;
          activeHistoryTokens.set(stateToken, historySlotKind);
        } else {
          stateToken = `asr-${historySlotKind}-${++modalTokenSeq}`;
          try {
            const currentState =
              window.history.state && typeof window.history.state === "object"
                ? (window.history.state as Record<string, unknown>)
                : {};
            const { key: _omitRouterKey, ...restState } = currentState;
            void _omitRouterKey;
            window.history.pushState(
              { ...restState, [tokenStateKey]: stateToken },
              "",
            );
            activeHistoryTokens.set(stateToken, historySlotKind);
          } catch {
            stateToken = null;
          }
        }
      }
    }

    const handlePopState = () => {
      if (listenColdReloadPopState) {
        const st = window.history?.state;
        const isBase =
          st &&
          typeof st === "object" &&
          (st as Record<string, unknown>).__asrColdEntryBase === true;
        if (isBase && isTopModal(id)) {
          if (preventDismissRef.current) {
            onPreventedDismissRef.current?.();
            return;
          }
          closedViaPopState = true;
          onCloseRef.current();
        }
        return;
      }
      if (!stateToken) return;
      const activeToken = readHistoryToken(tokenStateKey);
      if (activeToken !== stateToken && isTopModal(id)) {
        if (preventDismissRef.current) {
          try {
            const currentState =
              window.history.state && typeof window.history.state === "object"
                ? (window.history.state as Record<string, unknown>)
                : {};
            const { key: _omitRouterKey, ...restState } = currentState;
            void _omitRouterKey;
            window.history.pushState(
              { ...restState, [tokenStateKey]: stateToken },
              "",
            );
          } catch {
            // ignore pushState errors
          }
          onPreventedDismissRef.current?.();
          return;
        }
        closedViaPopState = true;
        activeHistoryTokens.delete(stateToken);
        onCloseRef.current();
      }
    };

    if (stateToken || listenColdReloadPopState) {
      window.addEventListener("popstate", handlePopState);
    }

    const focusTimer = window.setTimeout(() => {
      const container = containerRef?.current;
      if (!container) return;
      if (!container.contains(document.activeElement)) {
        const firstFocusable = Array.from<HTMLElement>(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).find(isElementVisible);
        if (firstFocusable) {
          firstFocusable.focus({ preventScroll: true });
        } else {
          container.focus({ preventScroll: true });
        }
      }
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isTopModal(id)) return;

      if (e.key === "Escape") {
        if (e.defaultPrevented) return;
        if (preventDismissRef.current) {
          e.preventDefault();
          onPreventedDismissRef.current?.();
          return;
        }
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key === "Tab" && containerRef?.current) {
        const focusables = Array.from<HTMLElement>(
          containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter(isElementVisible);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (
            !active ||
            active === first ||
            !containerRef.current.contains(active)
          ) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (
            !active ||
            active === last ||
            !containerRef.current.contains(active)
          ) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    // Focus containment: keep programmatic/assistive focus inside the top-most modal,
    // while allowing portaled stat popouts (`data-asr-stat-popout`) and tooltips (`role="tooltip"`).
    const handleFocusIn = (e: FocusEvent) => {
      if (!isTopModal(id)) return;
      const container = containerRef?.current;
      const target = e.target;
      if (!container || !(target instanceof Element)) return;
      if (container.contains(target)) return;
      if (
        target.closest('[data-asr-stat-popout="true"], [role="tooltip"]')
      ) {
        return;
      }
      const firstFocusable = Array.from<HTMLElement>(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).find(isElementVisible);
      if (firstFocusable) {
        firstFocusable.focus({ preventScroll: true });
      } else {
        container.focus({ preventScroll: true });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
      if (stateToken || listenColdReloadPopState) {
        window.removeEventListener("popstate", handlePopState);
      }
      if (stateToken) {
        activeHistoryTokens.delete(stateToken);
      }
      popModal(id);
      if (stateToken && !closedViaPopState && typeof window !== "undefined") {
        const tokenToClean = stateToken;
        if (readHistoryToken(tokenStateKey) === tokenToClean) {
          pendingReleasedTokenByKind[historySlotKind] = tokenToClean;
          queueMicrotask(() => {
            if (pendingReleasedTokenByKind[historySlotKind] !== tokenToClean) {
              return;
            }
            pendingReleasedTokenByKind[historySlotKind] = null;
            if (consumedHistoryTokens.has(tokenToClean)) {
              consumedHistoryTokens.delete(tokenToClean);
              return;
            }
            if (readHistoryToken(tokenStateKey) === tokenToClean) {
              window.history.back();
            }
          });
        } else {
          consumedHistoryTokens.delete(tokenToClean);
        }
      } else if (stateToken) {
        consumedHistoryTokens.delete(stateToken);
      }
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        if (previouslyFocused.isConnected) {
          previouslyFocused.focus({ preventScroll: true });
        }
      }
    };
  }, [
    isOpen,
    id,
    containerRef,
    allowGlobalSearch,
    enableBackClose,
    historySlotKind,
    topChrome,
    coldEntryBaseUrl,
  ]);
}
