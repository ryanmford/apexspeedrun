import { describe, it, expect, beforeEach } from "vitest";
import {
  appendPromoUtm,
  getAdoptCourseHref,
  getEligiblePromos,
  pickRandomPromo,
  resetLastShownPromo,
} from "../promo-policy";
import { isUtmForwardHost } from "../asr-utils";

describe("promo-policy", () => {
  beforeEach(() => {
    resetLastShownPromo();
  });

  it("strictly restricts personal player profiles to FREE grassroots promos only", () => {
    const eligible = getEligiblePromos({
      scope: "player",
      theme: "dark",
      entityKind: "player",
      entityName: "Olof Wood",
      entitySlug: "olof-wood",
      isCertifiedSetter: false,
    });

    expect(eligible.length).toBe(3);
    expect(eligible.every((item) => item.tier === "free")).toBe(true);

    const ids = new Set(eligible.map((item) => item.id));
    expect(ids.has("submit-run")).toBe(true);
    expect(ids.has("parkour-skool")).toBe(true);
    expect(ids.has("setter-cert")).toBe(true);
    // Skill Run & APW live permanently as compact identity rows in Bio
    expect(ids.has("skill-run")).toBe(false);
    expect(ids.has("apw")).toBe(false);

    // Paid / commercial promos must NEVER appear on personal profiles
    expect(ids.has("coach-mentorship")).toBe(false);
    expect(ids.has("apex-denver")).toBe(false);
    expect(ids.has("apex-merch")).toBe(false);
    expect(ids.has("apex-co")).toBe(false);

    for (let i = 0; i < 60; i++) {
      const picked = pickRandomPromo(
        {
          scope: "player",
          theme: "light",
          entityKind: "player",
          entityName: "Olof Wood",
          entitySlug: "olof-wood",
        },
        { rng: () => (i % 10) / 10 },
      );
      expect(picked.tier).toBe("free");
    }
  });

  it("excludes Course Setter Certification on already-certified setter profiles", () => {
    const eligible = getEligiblePromos({
      scope: "player",
      theme: "dark",
      entityKind: "setter",
      entityName: "Ryan Ford",
      entitySlug: "ryan-ford",
      isCertifiedSetter: true,
    });

    const ids = new Set(eligible.map((item) => item.id));
    expect(ids.has("setter-cert")).toBe(false);
    expect(ids.has("submit-run")).toBe(true);
    expect(ids.has("parkour-skool")).toBe(true);
  });

  it("geo-targets Apex Denver to Colorado/US and excludes non-US courses & self-promo", () => {
    const coloradoCourse = getEligiblePromos({
      scope: "course",
      theme: "dark",
      entityKind: "course",
      entityName: "C4C",
      entitySlug: "c4c",
      entityCountry: "USA",
      entityState: "Colorado",
      entityLocation: "Boulder, CO, USA",
    });
    const denverCo = coloradoCourse.find((p) => p.id === "apex-denver");
    expect(denverCo).toBeDefined();
    expect(denverCo?.weight).toBe(3);

    const londonCourse = getEligiblePromos({
      scope: "course",
      theme: "dark",
      entityKind: "course",
      entityName: "BFI",
      entitySlug: "bfi",
      entityCountry: "England",
      entityLocation: "London, England",
    });
    expect(londonCourse.some((p) => p.id === "apex-denver")).toBe(false);

    // Never advertise Apex Denver on the Apex Denver gym profile itself
    const apexDenverGym = getEligiblePromos({
      scope: "page",
      theme: "dark",
      entityKind: "gym",
      entityName: "Apex Denver",
      entityCountry: "USA",
      entityLocation: "Denver, Colorado",
    });
    expect(apexDenverGym.some((p) => p.id === "apex-denver")).toBe(false);
    // Gym profiles weight Apex Method Mentorship highest (weight 3)
    const mentorshipOnGym = apexDenverGym.find((p) => p.id === "coach-mentorship");
    expect(mentorshipOnGym?.weight).toBe(3);

    // Passive timezone geo-targeting on general pages when GPS is unavailable
    const londonHome = getEligiblePromos({
      scope: "page",
      theme: "dark",
      timeZone: "Europe/London",
    });
    expect(londonHome.some((p) => p.id === "apex-denver")).toBe(false);

    const tokyoHome = getEligiblePromos({
      scope: "page",
      theme: "dark",
      timeZone: "Asia/Tokyo",
    });
    expect(tokyoHome.some((p) => p.id === "apex-denver")).toBe(false);

    const denverHome = getEligiblePromos({
      scope: "page",
      theme: "dark",
      timeZone: "America/Denver",
    });
    expect(denverHome.find((p) => p.id === "apex-denver")?.weight).toBe(3);

    // Entity geo metadata always overrides user timezone (Denver viewer on London course)
    const denverViewerOnLondonCourse = getEligiblePromos({
      scope: "course",
      theme: "dark",
      entityKind: "course",
      entityName: "BFI",
      entityCountry: "England",
      timeZone: "America/Denver",
    });
    expect(denverViewerOnLondonCourse.some((p) => p.id === "apex-denver")).toBe(false);
  });

  it("uses Apex Movement CO branding, links to apexmovement.co, and appends UTM tags", () => {
    const eligible = getEligiblePromos({
      scope: "course",
      theme: "light",
      entityKind: "course",
      entityName: "C4C",
      entitySlug: "c4c",
      entityCountry: "USA",
      entityState: "Colorado",
    });

    // Courses omit redundant Submit a Run
    expect(eligible.some((p) => p.id === "submit-run")).toBe(false);

    const apexCo = eligible.find((p) => p.id === "apex-co");
    expect(apexCo?.title).toBe("Apex Movement CO");
    expect(apexCo?.href).toContain("https://apexmovement.co/");
    expect(apexCo?.href).toContain("theme=light");
    expect(apexCo?.href).toContain("utm_source=apexspeedrun");
    expect(apexCo?.href).toContain("utm_medium=promo_footer");
    expect(apexCo?.href).toContain("utm_campaign=apex-co");
    expect(apexCo?.href).toContain("utm_content=course");

    const mentorship = eligible.find((p) => p.id === "coach-mentorship");
    expect(mentorship?.title).toBe("Apex Method Mentorship");
    expect(mentorship?.href).toContain("https://apexmovement.co/coach");
    expect(mentorship?.href).toContain("utm_campaign=coach-mentorship");

    const skillRun = eligible.find((p) => p.id === "skill-run");
    expect(skillRun?.accent).toBe("blue");

    const apw = eligible.find((p) => p.id === "apw");
    expect(apw?.href).toContain("q=C4C");
    expect(apw?.href).toContain("theme=light");
    expect(apw?.href).toContain("utm_campaign=apw");
  });

  it("builds prefilled Adopt This Course mailto links without mutating non-http URLs", () => {
    const mailto = getAdoptCourseHref("C4C");
    expect(mailto).toBe(
      "mailto:apexmovement@gmail.com?subject=Course%20Sponsorship%20Enquiry%3A%20C4C",
    );
    expect(appendPromoUtm(mailto, "adopt-course", "course")).toBe(mailto);
  });

  it("avoids repeating the immediately previous promo across consecutive picks", () => {
    const ctx = {
      scope: "course" as const,
      theme: "dark" as const,
      entityCountry: "USA",
      entityState: "Colorado",
    };
    const first = pickRandomPromo(ctx, { rng: () => 0 });
    const second = pickRandomPromo(ctx, { rng: () => 0 });
    expect(second.id).not.toBe(first.id);
  });

  it("normalizes www. across canonical Apex hosts for UTM forwarding and skips third-party hosts", () => {
    expect(isUtmForwardHost("https://www.skool.com/apexparkour")).toBe(true);
    expect(isUtmForwardHost("https://skool.com/apexparkour")).toBe(true);
    expect(isUtmForwardHost("https://www.apexmovement.co/coach")).toBe(true);
    expect(isUtmForwardHost("https://apexmovement.com")).toBe(true);
    expect(isUtmForwardHost("https://www.apexskillrun.com/challenges/tivoli")).toBe(true);
    expect(isUtmForwardHost("https://apexparkourworld.com/")).toBe(true);
    expect(isUtmForwardHost("https://www.apexspeedrun.com/courses/c4c")).toBe(true);

    expect(isUtmForwardHost("https://youtube.com/watch?v=abcDEF12345")).toBe(false);
    expect(isUtmForwardHost("https://venmo.com/u/ryanmford")).toBe(false);
    expect(isUtmForwardHost("https://evil-apexmovement.co/phish")).toBe(false);
    expect(isUtmForwardHost("mailto:apexmovement@gmail.com")).toBe(false);

    const skoolWithUtm = appendPromoUtm(
      "https://www.skool.com/apexparkour",
      "parkour-skool",
      "player",
    );
    expect(skoolWithUtm).toContain("utm_source=apexspeedrun");
    expect(skoolWithUtm).toContain("utm_campaign=parkour-skool");
    expect(skoolWithUtm).toContain("utm_content=player");

    const externalVenmo = "https://venmo.com/u/ryanmford";
    expect(appendPromoUtm(externalVenmo, "tip-setter", "course")).toBe(externalVenmo);
  });
});

