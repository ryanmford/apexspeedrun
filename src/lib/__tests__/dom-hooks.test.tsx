// @vitest-environment happy-dom
import React, { useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useModalBehavior, hasActiveModal } from "../../hooks/useModalBehavior";
import { useSwipeSheet } from "../../hooks/useSwipeSheet";
import {
  __resetPwaReloadGuardForTests,
  canAttemptChunkErrorReload,
  flushPendingSwUpdateReload,
  registerAutoReloadBusyCheck,
  requestSafeSwUpdateReload,
  setSubmitSessionReloadLock,
  setVideoLabSessionReloadLock,
} from "../pwa-reload-guard";
import { syncClientJsonLdTag } from "../asr-seo";
import { PersonAutocompleteInput } from "../../components/common/submit/PersonAutocompleteInput";

// Enable React act() environment in happy-dom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe("DOM behavioral hooks & PWA reload guard", () => {
  let appRootEl: HTMLDivElement;
  let portalHostEl: HTMLDivElement;
  let reactRoot: Root | null = null;

  beforeEach(() => {
    __resetPwaReloadGuardForTests();
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    appRootEl = document.createElement("div");
    appRootEl.id = "root";
    const bgBtn = document.createElement("button");
    bgBtn.id = "bg-btn";
    bgBtn.textContent = "Background";
    appRootEl.appendChild(bgBtn);
    document.body.appendChild(appRootEl);

    portalHostEl = document.createElement("div");
    portalHostEl.id = "portal-host";
    document.body.appendChild(portalHostEl);
    reactRoot = createRoot(portalHostEl);
  });

  afterEach(() => {
    if (reactRoot) {
      act(() => {
        reactRoot?.unmount();
      });
      reactRoot = null;
    }
    __resetPwaReloadGuardForTests();
    vi.restoreAllMocks();
  });

  it("isolates #root via aria-hidden/inert, routes Escape LIFO, and keeps lightbox history tokens separate from shell tokens", () => {
    const onCloseParent = vi.fn();
    const onCloseChild = vi.fn();
    const onBlockedParent = vi.fn();

    function ModalHarness({
      parentOpen,
      childOpen,
      preventParentDismiss = false,
    }: {
      parentOpen: boolean;
      childOpen: boolean;
      preventParentDismiss?: boolean;
    }) {
      const parentRef = useRef<HTMLDivElement>(null);
      const childRef = useRef<HTMLDivElement>(null);

      useModalBehavior(parentOpen, onCloseParent, parentRef, {
        enableBackClose: true,
        historySlotKind: "shell",
        preventDismiss: preventParentDismiss,
        onPreventedDismiss: onBlockedParent,
      });

      useModalBehavior(childOpen, onCloseChild, childRef, {
        enableBackClose: true,
        historySlotKind: "lightbox",
      });

      return (
        <>
          {parentOpen && (
            <div ref={parentRef} data-testid="parent-modal">
              <button type="button">Parent Action</button>
            </div>
          )}
          {childOpen && (
            <div ref={childRef} data-testid="child-lightbox">
              <button type="button">Lightbox Action</button>
            </div>
          )}
        </>
      );
    }

    act(() => {
      reactRoot!.render(<ModalHarness parentOpen={true} childOpen={false} />);
    });

    expect(hasActiveModal()).toBe(true);
    expect(appRootEl.getAttribute("aria-hidden")).toBe("true");
    const shellToken = (window.history.state as Record<string, unknown>)
      ?.__asrModalToken;
    expect(typeof shellToken).toBe("string");

    // Stack a lightbox modal on top of the shell modal — must NOT overwrite __asrModalToken
    act(() => {
      reactRoot!.render(<ModalHarness parentOpen={true} childOpen={true} />);
    });

    const stackedState = window.history.state as Record<string, unknown>;
    expect(stackedState.__asrModalToken).toBe(shellToken);
    expect(typeof stackedState.__asrLightboxModalToken).toBe("string");

    // Escape closes ONLY the top-most lightbox modal (LIFO)
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onCloseChild).toHaveBeenCalledTimes(1);
    expect(onCloseParent).not.toHaveBeenCalled();

    // Unmount child, enable preventDismiss on parent, and press Escape
    act(() => {
      reactRoot!.render(
        <ModalHarness
          parentOpen={true}
          childOpen={false}
          preventParentDismiss={true}
        />,
      );
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onBlockedParent).toHaveBeenCalledTimes(1);
    expect(onCloseParent).not.toHaveBeenCalled();

    // Close all modals — #root aria-hidden must be restored
    act(() => {
      reactRoot!.render(<ModalHarness parentOpen={false} childOpen={false} />);
    });
    expect(hasActiveModal()).toBe(false);
    expect(appRootEl.getAttribute("aria-hidden")).toBeNull();
  });

  it("snaps swipe sheet back cleanly when preventDismiss is true and ignores drags starting on .mapboxgl-canvas", () => {
    Object.defineProperty(window, "innerWidth", {
      value: 390,
      configurable: true,
      writable: true,
    });

    const onDismiss = vi.fn();

    function SheetHarness({ preventDismiss }: { preventDismiss: boolean }) {
      const panelRef = useRef<HTMLDivElement>(null);
      const scrollRef = useRef<HTMLDivElement>(null);
      const handlers = useSwipeSheet({
        panelRef,
        scrollRef,
        enabled: true,
        preventDismiss,
        dismissDistancePx: 80,
        onDismiss,
      });

      return (
        <div
          ref={panelRef}
          data-testid="sheet-panel"
          {...handlers}
        >
          <div data-swipe-handle data-testid="drag-handle">
            Handle
          </div>
          <div ref={scrollRef} data-testid="sheet-body">
            <div className="mapboxgl-map">
              <canvas className="mapboxgl-canvas" data-testid="map-canvas" />
            </div>
          </div>
        </div>
      );
    }

    act(() => {
      reactRoot!.render(<SheetHarness preventDismiss={true} />);
    });

    const panel = portalHostEl.querySelector(
      '[data-testid="sheet-panel"]',
    ) as HTMLDivElement;
    const handle = portalHostEl.querySelector(
      '[data-testid="drag-handle"]',
    ) as HTMLDivElement;
    const mapCanvas = portalHostEl.querySelector(
      '[data-testid="map-canvas"]',
    ) as HTMLCanvasElement;

    // 1. Pointer drag starting inside .mapboxgl-canvas must NOT translate the sheet panel
    act(() => {
      mapCanvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          clientX: 100,
          clientY: 120,
          button: 0,
        }),
      );
      panel.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          clientX: 100,
          clientY: 260,
        }),
      );
      panel.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          clientX: 100,
          clientY: 260,
        }),
      );
    });
    expect(panel.style.transform).toBe("");
    expect(onDismiss).not.toHaveBeenCalled();

    // 2. Downward swipe on handle while preventDismiss=true applies rubber-band transform, fires onDismiss, and snaps back (never sliding to 105%)
    act(() => {
      handle.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 2,
          pointerType: "touch",
          isPrimary: true,
          clientX: 120,
          clientY: 80,
          button: 0,
        }),
      );
      panel.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 2,
          pointerType: "touch",
          isPrimary: true,
          clientX: 120,
          clientY: 240,
        }),
      );
    });
    expect(panel.style.transform).toContain("translate3d(0,");
    expect(panel.style.transform).not.toContain("105%");

    act(() => {
      panel.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 2,
          pointerType: "touch",
          isPrimary: true,
          clientX: 120,
          clientY: 240,
        }),
      );
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(panel.style.transform).not.toContain("105%");
  });

  it("defers Service Worker & stale-chunk auto-reloads during Submit, Video Lab (/lab), or modal sessions and flushes once idle", () => {
    window.sessionStorage.clear();
    const swReloadSpy = vi.fn();
    let modalOpen = false;
    const unregister = registerAutoReloadBusyCheck(() => modalOpen);

    // Block via active Submit upload session
    setSubmitSessionReloadLock(true);
    expect(requestSafeSwUpdateReload(swReloadSpy)).toBe(false);
    expect(swReloadSpy).not.toHaveBeenCalled();
    expect(canAttemptChunkErrorReload(100_000)).toBe(false);

    // Unlock Submit, but Video Lab (/lab) timing session is active -> still deferred!
    setVideoLabSessionReloadLock(true);
    setSubmitSessionReloadLock(false);
    expect(swReloadSpy).not.toHaveBeenCalled();

    // Modal also opens while Video Lab unlocks -> still deferred!
    modalOpen = true;
    setVideoLabSessionReloadLock(false);
    expect(swReloadSpy).not.toHaveBeenCalled();

    // Modal closes and flush runs -> queued SW update fires exactly once!
    modalOpen = false;
    expect(flushPendingSwUpdateReload()).toBe(true);
    expect(swReloadSpy).toHaveBeenCalledTimes(1);
    expect(flushPendingSwUpdateReload()).toBe(false);

    // Stale-chunk reload enforces 15s one-shot cooldown
    expect(canAttemptChunkErrorReload(200_000)).toBe(true);
    expect(canAttemptChunkErrorReload(205_000)).toBe(false);
    expect(canAttemptChunkErrorReload(220_000)).toBe(true);

    unregister();
  });

  it("preserves prerendered entity JSON-LD on initial directory-snapshot mount and overwrites on subsequent SPA navigation", () => {
    const prerenderScript = document.createElement("script");
    prerenderScript.type = "application/ld+json";
    prerenderScript.setAttribute("data-asr-jsonld", "true");
    prerenderScript.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Person",
      name: "Dante Grazioli",
    });
    document.head.appendChild(prerenderScript);

    // Phase-1 cold boot before player detail hydrates: preservePrerendered=true must NOT clobber Person schema with WebApplication fallback
    syncClientJsonLdTag(
      document,
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: "APEX SPEED RUN",
      },
      { preservePrerendered: true },
    );

    const afterInitial = JSON.parse(
      document.head.querySelector('script[data-asr-jsonld="true"]')!
        .textContent!,
    ) as Record<string, unknown>;
    expect(afterInitial["@type"]).toBe("Person");
    expect(afterInitial.name).toBe("Dante Grazioli");

    // Subsequent client SPA navigation without preservePrerendered updates the tag cleanly
    syncClientJsonLdTag(document, {
      "@context": "https://schema.org",
      "@type": "SportsActivityLocation",
      name: "CIVIC CENTER SPRINT",
    });
    const afterNav = JSON.parse(
      document.head.querySelector('script[data-asr-jsonld="true"]')!
        .textContent!,
    ) as Record<string, unknown>;
    expect(afterNav["@type"]).toBe("SportsActivityLocation");
    expect(afterNav.name).toBe("CIVIC CENTER SPRINT");
  });

  it("binds single-person PersonAutocompleteInput id to a labelable <button> edit trigger that restores selection on Escape without wiping", () => {
    function SinglePersonHarness() {
      const [val, setVal] = React.useState("Dante Grazioli");
      return (
        <div>
          <label htmlFor="asr-test-runner" data-testid="runner-label">
            Player
          </label>
          <PersonAutocompleteInput
            id="asr-test-runner"
            value={val}
            onChange={setVal}
            people={[
              {
                name: "Dante Grazioli",
                key: "dantegrazioli",
                searchKey: "dante grazioli",
                gender: "M",
                flag: "🇺🇸",
                subtitle: "20 Runs",
                weight: 20,
              },
              {
                name: "Ryan Ford",
                key: "ryanford",
                searchKey: "ryan ford",
                gender: "M",
                flag: "🇺🇸",
                subtitle: "15 Runs",
                weight: 15,
              },
            ]}
            placeholder="Runner name"
            ariaLabel="Player"
            isDark={true}
            inputCls="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-[16px]"
          />
        </div>
      );
    }

    act(() => {
      reactRoot!.render(<SinglePersonHarness />);
    });

    const triggerEl = portalHostEl.querySelector(
      "#asr-test-runner",
    ) as HTMLElement;
    expect(triggerEl).not.toBeNull();
    // Must be a labelable HTMLButtonElement (never a non-labelable <div>)
    expect(triggerEl.tagName).toBe("BUTTON");
    expect(triggerEl.textContent).toContain("Dante Grazioli");

    // Activating the button switches #asr-test-runner to a live <input> prefilled with the current selection
    act(() => {
      triggerEl.click();
    });

    const editInput = portalHostEl.querySelector(
      "#asr-test-runner",
    ) as HTMLInputElement;
    expect(editInput).not.toBeNull();
    expect(editInput.tagName).toBe("INPUT");
    expect(editInput.value).toBe("Dante Grazioli");

    // Pressing Escape cancels editing non-destructively and restores the locked button with "Dante Grazioli" intact
    act(() => {
      editInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    const restoredBtn = portalHostEl.querySelector(
      "#asr-test-runner",
    ) as HTMLElement;
    expect(restoredBtn.tagName).toBe("BUTTON");
    expect(restoredBtn.textContent).toContain("Dante Grazioli");
  });
});

