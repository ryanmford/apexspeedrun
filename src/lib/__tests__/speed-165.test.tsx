// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildProductionCsp,
  isPrivateOrLoopbackHost,
  isTrustedRequestHost,
  resolveTrustedRequestOrigin,
} from "../server-utils";
import { resolvePageMeta } from "../../meta-injector";
import {
  __resetServerCompressionCachesForTests,
  getEntityCacheStats,
  recordEntityDetailNotFound,
} from "../../../server/compression";
import { filterAndRankSearchSetters } from "../../components/common/search-engine";
import { PersonAutocompleteInput } from "../../components/common/submit/PersonAutocompleteInput";
import { ASRGlobalSearch } from "../../components/common/ASRGlobalSearch";
import {
  InlineChunkErrorBoundary,
  ModalChunkErrorBoundary,
} from "../../components/common/ModalChunkBoundary";
import { hasActiveModal } from "../../hooks/useModalBehavior";
import { useAppStore } from "../../store/useAppStore";
import { useDataStore } from "../../store/useDataStore";
import {
  MAX_SESSION_QUEUE_COURSES,
  useSessionQueueStore,
} from "../../store/useSessionQueueStore";
import type { SetterProfile } from "../../types";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let hostEl: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) {
    const r = root;
    root = null;
    act(() => {
      r.unmount();
    });
  }
  if (hostEl) {
    hostEl.remove();
    hostEl = null;
  }
  document.body.innerHTML = "";
  useSessionQueueStore.getState().clearQueue();
  useAppStore.setState({ isSearchOpen: false });
  __resetServerCompressionCachesForTests();
  vi.restoreAllMocks();
});

describe("SPEED-165 — 4-App Security, Offline PWA, Modal Containment & Search/Header Unification", () => {
  it("scopes shared-tenant .run.app / .onrender.com host trust and preserves exact custom-domain Host over shared-tenant X-Forwarded-Host", () => {
    expect(isTrustedRequestHost("apexspeedrun.com")).toBe(true);
    expect(isTrustedRequestHost("apexspeedrun.com.")).toBe(true);
    expect(isTrustedRequestHost("ais-dev-demo-12345.us-west1.run.app")).toBe(true);
    expect(isTrustedRequestHost("ais-pre-demo-12345.run.app")).toBe(true);
    expect(isTrustedRequestHost("asr-prod.onrender.com")).toBe(true);
    expect(isTrustedRequestHost("apexspeedrun-api.onrender.com")).toBe(true);

    expect(isTrustedRequestHost("attacker.run.app")).toBe(false);
    expect(isTrustedRequestHost("phishing-tenant.onrender.com")).toBe(false);
    expect(isTrustedRequestHost("evil-apexspeedrun.com")).toBe(false);

    expect(
      resolveTrustedRequestOrigin({
        host: "apexspeedrun.com",
        forwardedHost: "attacker.run.app",
      }),
    ).toBe("https://apexspeedrun.com");

    // Shared-tenant forwardedHost must not downgrade/override an exact custom-domain Host
    expect(
      resolveTrustedRequestOrigin({
        host: "apexspeedrun.com",
        forwardedHost: "ais-dev-demo-12345.run.app",
      }),
    ).toBe("https://apexspeedrun.com");

    expect(
      resolveTrustedRequestOrigin({
        host: "ais-dev-demo-12345.run.app",
      }),
    ).toBe("https://ais-dev-demo-12345.run.app");
  });

  it("blocks trailing-dot loopback/metadata hosts, single-label numeric IPs, hex IPv6-mapped, NAT64, and 6to4 private addresses and omits cdnjs from CSP", () => {
    expect(isPrivateOrLoopbackHost("localhost.")).toBe(true);
    expect(isPrivateOrLoopbackHost("metadata.google.internal.")).toBe(true);
    expect(isPrivateOrLoopbackHost("2130706433")).toBe(true);
    expect(isPrivateOrLoopbackHost("0x7f000001")).toBe(true);
    expect(isPrivateOrLoopbackHost("[::ffff:7f00:1]")).toBe(true);
    expect(isPrivateOrLoopbackHost("::ffff:0:a9fe:a9fe")).toBe(true);
    expect(isPrivateOrLoopbackHost("64:ff9b::a9fe:a9fe")).toBe(true);
    expect(isPrivateOrLoopbackHost("64:ff9b::169.254.169.254")).toBe(true);
    expect(isPrivateOrLoopbackHost("2002:7f00:0001::1")).toBe(true);
    expect(isPrivateOrLoopbackHost("2002:c0a8:0101::")).toBe(true);
    expect(isPrivateOrLoopbackHost("::7f00:1")).toBe(true);

    // Public routable literals and domains remain permitted
    expect(isPrivateOrLoopbackHost("8.8.8.8")).toBe(false);
    expect(isPrivateOrLoopbackHost("::ffff:0808:0808")).toBe(false);
    expect(isPrivateOrLoopbackHost("apexspeedrun.com")).toBe(false);

    const csp = buildProductionCsp(["'sha256-test'"]);
    expect(csp).not.toContain("cdnjs.cloudflare.com");
    expect(csp).toContain("https://api.mapbox.com");
  });

  it("resolves dedicated SSR metadata for bare /players, /teams, /gyms, and /regions directory routes and tracks entityCache.notFound", () => {
    const sp = new URLSearchParams();
    const playersMeta = resolvePageMeta(null, "/players", sp);
    expect(playersMeta.title).toBe("PLAYERS — APEX SPEED RUN");
    expect(playersMeta.ogTitle).toBe("GLOBAL PLAYERS");
    expect(playersMeta.notFound).toBe(false);

    const teamsMeta = resolvePageMeta(null, "/teams", sp);
    expect(teamsMeta.title).toBe("TEAMS — APEX SPEED RUN");
    expect(teamsMeta.ogTitle).toBe("TEAM STANDINGS");

    const gymsMeta = resolvePageMeta(null, "/gyms", sp);
    expect(gymsMeta.title).toBe("GYMS — APEX SPEED RUN");
    expect(gymsMeta.ogTitle).toBe("GYM STANDINGS");

    const regionsMeta = resolvePageMeta(null, "/regions", sp);
    expect(regionsMeta.title).toBe("REGIONS & COUNTRIES — APEX SPEED RUN");
    expect(regionsMeta.ogTitle).toBe("GLOBAL REGIONS");

    expect(getEntityCacheStats().notFound).toBe(0);
    recordEntityDetailNotFound();
    recordEntityDetailNotFound();
    expect(getEntityCacheStats().notFound).toBe(2);
  });

  it("protects index.html offline PWA boot from destructive CacheStorage wipes and uses non-destructive 15s watchdog fallback", () => {
    const indexHtml = fs.readFileSync(
      path.join(process.cwd(), "index.html"),
      "utf-8",
    );
    expect(indexHtml).toContain('removeAttribute("data-asr-boot-fallback")');
    expect(indexHtml).toContain("navigator.onLine === false");
    expect(indexHtml).toContain("triggerRecovery(false);");
    expect(indexHtml).toContain("}, 15000);");
  });

  it("preserves single-person committed selection when clearing draft and blurring in PersonAutocompleteInput, while clearing on explicit chip remove", () => {
    const onChange = vi.fn();
    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    act(() => {
      root!.render(
        <PersonAutocompleteInput
          id="runner-input"
          value="Ryan Ford"
          onChange={onChange}
          people={[
            {
              key: "ryanford",
              name: "Ryan Ford",
              subtitle: "USA",
              weight: 10,
              searchKey: "ryan ford",
            },
          ]}
          placeholder="Athlete name"
          ariaLabel="Athlete"
          isDark
          inputCls="w-full min-h-[44px] px-3.5 py-2 rounded-xl border text-[16px]"
        />,
      );
    });

    const editChipBtn = hostEl.querySelector<HTMLButtonElement>("#runner-input");
    expect(editChipBtn).not.toBeNull();
    act(() => {
      editChipBtn!.click();
    });

    const clearDraftBtn = hostEl.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear Athlete"]',
    );
    expect(clearDraftBtn).not.toBeNull();
    act(() => {
      clearDraftBtn!.click();
    });

    const inputEl = hostEl.querySelector<HTMLInputElement>("input#runner-input");
    expect(inputEl).not.toBeNull();
    expect(inputEl!.value).toBe("");

    act(() => {
      inputEl!.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
      inputEl!.blur();
    });

    // Must NOT wipe committed value on empty edit blur
    expect(onChange).not.toHaveBeenCalledWith("");
    expect(hostEl.textContent).toContain("Ryan Ford");

    // Explicit outer Remove chip button still clears
    const removeChipBtn = hostEl.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Ryan Ford"]',
    );
    expect(removeChipBtn).not.toBeNull();
    act(() => {
      removeChipBtn!.click();
    });
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("matches setters by @igHandle and supports 2-stage Escape + 12/12 Session Circuit cap feedback in ASRGlobalSearch", () => {
    const setters: SetterProfile[] = [
      {
        name: "Ryan Ford",
        leads: 5,
        assists: 2,
        sets: 7,
        impact: 42,
        location: "Denver, USA",
        igHandle: "@ryanmford",
        searchKey: "ryan ford denver usa",
      },
      {
        name: "Alex Smith",
        leads: 2,
        assists: 1,
        sets: 3,
        impact: 12,
        location: "London, UK",
        igHandle: "@alexukpk",
      },
    ];

    const matched = filterAndRankSearchSetters(
      setters,
      "ryanmford",
      ["ryanmford"],
      false,
    );
    expect(matched).toHaveLength(1);
    expect(matched[0].name).toBe("Ryan Ford");

    // Populate 12/12 courses in Session Queue and add a 13th course to DataStore
    const fullTwelve = Array.from(
      { length: MAX_SESSION_QUEUE_COURSES },
      (_, i) => `COURSE ${i + 1}`,
    );
    useSessionQueueStore.getState().setQueueCourses(fullTwelve);
    useDataStore.setState({
      masterCourseList: [
        {
          name: "TIVOLI QUAD",
          city: "Denver",
          country: "USA",
          totalAllTimeRuns: 15,
        },
      ],
      cMet: {
        "TIVOLI QUAD": {
          name: "TIVOLI QUAD",
          city: "Denver",
          country: "USA",
          totalAllTimeRuns: 15,
        },
      },
    });
    useAppStore.setState({ isSearchOpen: true });

    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    act(() => {
      root!.render(
        <MemoryRouter initialEntries={["/courses?eventType=2026"]}>
          <ASRGlobalSearch theme="dark" />
        </MemoryRouter>,
      );
    });

    const searchInput = document.body.querySelector<HTMLInputElement>(
      'input[placeholder="search Apex Speed Run..."]',
    );
    expect(searchInput).not.toBeNull();

    // Attempt to queue 13th course -> shows 12/12 circuit cap notice
    const addBtn = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Add TIVOLI QUAD to session circuit"]',
    );
    expect(addBtn).not.toBeNull();
    act(() => {
      addBtn!.click();
    });
    expect(document.body.textContent).toContain(
      `Session circuit full (${MAX_SESSION_QUEUE_COURSES}/${MAX_SESSION_QUEUE_COURSES} courses)`,
    );

    // Type query -> 1st Escape clears query without closing modal; 2nd Escape closes modal
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(searchInput, "tivoli");
      searchInput!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(searchInput!.value).toBe("tivoli");

    act(() => {
      searchInput!.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(searchInput!.value).toBe("");
    expect(useAppStore.getState().isSearchOpen).toBe(true);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(useAppStore.getState().isSearchOpen).toBe(false);
  });

  it("gates ModalChunkErrorBoundary when isOpen=false, registers on modal stack when open, and isolates nested errors in InlineChunkErrorBoundary", () => {
    const Boom = (): React.ReactElement => {
      throw new Error("Failed to fetch dynamically imported module");
    };
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    hostEl = document.createElement("div");
    document.body.appendChild(hostEl);
    root = createRoot(hostEl);

    // Closed persistent modal boundary should not render dialog or lock modal stack
    act(() => {
      root!.render(
        <ModalChunkErrorBoundary
          title="Submit"
          isOpen={false}
          onDismiss={() => {}}
        >
          <Boom />
        </ModalChunkErrorBoundary>,
      );
    });
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    expect(hasActiveModal()).toBe(false);

    // Open modal boundary renders alertdialog and registers on modal stack
    act(() => {
      root!.render(
        <ModalChunkErrorBoundary
          title="Submit"
          isOpen={true}
          onDismiss={() => {}}
        >
          <Boom />
        </ModalChunkErrorBoundary>,
      );
    });
    expect(document.body.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(hasActiveModal()).toBe(true);

    // InlineChunkErrorBoundary keeps parent tree intact
    act(() => {
      root!.render(
        <div data-parent-shell="intact">
          <InlineChunkErrorBoundary isDark label="New Course Form">
            <Boom />
          </InlineChunkErrorBoundary>
        </div>,
      );
    });
    expect(
      hostEl.querySelector('[data-parent-shell="intact"]'),
    ).not.toBeNull();
    expect(hostEl.textContent).toContain("Retry");

    warnSpy.mockRestore();
    errSpy.mockRestore();
  });
});
