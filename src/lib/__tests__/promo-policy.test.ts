import { describe, it, expect, beforeEach } from "vitest";
import {
  appendEcosystemUtm,
  appendPromoUtm,
  getAdoptCourseHref,
  getEligiblePromos,
  pickRandomPromo,
  resetLastShownPromo,
} from "../promo-policy";
import { CONFIG, isUtmForwardHost } from "../asr-utils";

describe("promo-policy", () => {
  beforeEach(() => {
    resetLastShownPromo();
  });

  it("strictly restricts personal player profiles to FREE grassroots promos only and omits setter-cert", () => {
    const eligible = getEligiblePromos({
      scope: "player",
      theme: "dark",
      entityKind: "player",
      entityName: "Olof Wood",
      entitySlug: "olof-wood",
    });

    expect(eligible.length).toBe(4);
    expect(eligible.every((item) => item.tier === "free")).toBe(true);

    const ids = new Set(eligible.map((item) => item.id));
    expect(ids.has("submit-run")).toBe(true);
    expect(ids.has("submit-course")).toBe(true);
    expect(ids.has("parkour-skool")).toBe(true);
    expect(ids.has("apex-blog")).toBe(true);
    // Skill Run & APW live permanently as compact identity rows in Bio; YouTube stays off personal profiles
    expect(ids.has("skill-run")).toBe(false);
    expect(ids.has("apw")).toBe(false);
    expect(ids.has("youtube")).toBe(false);

    // Paid / commercial promos must NEVER appear on personal profiles
    expect(ids.has("coach-mentorship")).toBe(false);
    expect(ids.has("apex-denver")).toBe(false);
    expect(ids.has("apex-merch")).toBe(false);

    // Course Setter Certification must never appear anywhere
    expect((ids as Set<string>).has("setter-cert")).toBe(false);
    expect((ids as Set<string>).has("apex-co")).toBe(false);

    // Keep Apex Parkour Skool URL and subtitle intact
    const skool = eligible.find((item) => item.id === "parkour-skool");
    expect(skool?.subtitle).toBe(
      "Free community, training programs, & live coaching calls",
    );
    expect(skool?.href).toContain(CONFIG.SKOOL_LINK);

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

  it("excludes Course Setter Certification across all scopes and matches HQ links for Substack & Shop", () => {
    const coursePromos = getEligiblePromos({
      scope: "course",
      theme: "dark",
      entityKind: "course",
      entityName: "C4C",
      entitySlug: "c4c",
      entityCountry: "USA",
      entityState: "Colorado",
      runCount: 12,
    });
    expect(
      coursePromos.some((p) => p.title.toLowerCase().includes("certification")),
    ).toBe(false);

    const blog = coursePromos.find((p) => p.id === "apex-blog");
    expect(blog?.href).toContain("https://apexmovement.substack.com/");
    expect(blog?.href).toContain("utm_source=apexspeedrun");
    expect(blog?.href).toContain("utm_campaign=apex-blog");

    const merch = coursePromos.find((p) => p.id === "apex-merch");
    expect(merch?.href).toContain("https://shop.apexmovement.com/");
    expect(merch?.href).toContain("utm_campaign=apex-merch");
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
    expect(denverCo?.subtitle).toBe("Train at the flagship gym in Colorado");

    const texasCourse = getEligiblePromos({
      scope: "course",
      theme: "dark",
      entityKind: "course",
      entityName: "Austin Line",
      entityCountry: "USA",
      entityState: "Texas",
      entityLocation: "Austin, TX, USA",
    });
    const denverTx = texasCourse.find((p) => p.id === "apex-denver");
    expect(denverTx?.weight).toBe(1);
    expect(denverTx?.subtitle).toBe("Visiting Colorado? Drop in at Apex Denver");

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

  it("handles course deduplication and contextual low-run / empty-region prompts", () => {
    const busyCourse = getEligiblePromos({
      scope: "course",
      theme: "light",
      entityKind: "course",
      entityName: "C4C",
      entitySlug: "c4c",
      entityCountry: "USA",
      entityState: "Colorado",
      runCount: 15,
    });
    // High-run courses omit Submit a Run and APW (dedicated APW card already shown above)
    expect(busyCourse.some((p) => p.id === "submit-run")).toBe(false);
    expect(busyCourse.some((p) => p.id === "apw")).toBe(false);
    expect(busyCourse.some((p) => p.id === "submit-course")).toBe(false);

    const mentorship = busyCourse.find((p) => p.id === "coach-mentorship");
    expect(mentorship?.title).toBe("Apex Method Mentorship");
    expect(mentorship?.href).toContain("https://apexmovement.co/coach");
    expect(mentorship?.href).toContain("utm_campaign=coach-mentorship");

    const skillRun = busyCourse.find((p) => p.id === "skill-run");
    expect(skillRun?.accent).toBe("blue");

    // Low-run course surfaces Claim the Record
    const freshCourse = getEligiblePromos({
      scope: "course",
      theme: "dark",
      entityKind: "course",
      entityName: "New Line",
      runCount: 0,
    });
    const claim = freshCourse.find((p) => p.id === "submit-run");
    expect(claim?.title).toBe("Claim the Record");
    expect(claim?.weight).toBe(3);

    // Empty region surfaces Set a Course with high weight; non-empty region omits it
    const emptyRegion = getEligiblePromos({
      scope: "page",
      theme: "dark",
      entityKind: "region",
      entityName: "Reykjavik",
      courseCount: 0,
    });
    expect(emptyRegion.find((p) => p.id === "submit-course")?.weight).toBe(4);

    const populatedRegion = getEligiblePromos({
      scope: "page",
      theme: "dark",
      entityKind: "region",
      entityName: "Denver",
      courseCount: 5,
    });
    expect(populatedRegion.some((p) => p.id === "submit-course")).toBe(false);
  });

  it("builds prefilled Adopt This Course mailto links with optional location without mutating non-http URLs", () => {
    const mailto = getAdoptCourseHref("C4C", "Boulder, CO");
    expect(mailto).toContain("mailto:apexmovement@gmail.com?");
    expect(mailto).toContain("subject=Course%20Sponsorship%20Enquiry%3A%20C4C");
    expect(mailto).toContain("Location%3A%20Boulder%2C%20CO");
    expect(appendPromoUtm(mailto, "adopt-course", "course")).toBe(mailto);
  });

  it("cycles through unseen promos before repeating", () => {
    const ctx = {
      scope: "player" as const,
      theme: "dark" as const,
      entityKind: "player" as const,
    };
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      seen.add(pickRandomPromo(ctx, { rng: () => 0 }).id);
    }
    expect(seen.size).toBe(4);
  });

  it("normalizes www. across canonical Apex hosts for UTM forwarding and skips third-party hosts", () => {
    expect(isUtmForwardHost("https://www.skool.com/apexparkour")).toBe(true);
    expect(isUtmForwardHost("https://skool.com/apexparkour")).toBe(true);
    expect(isUtmForwardHost("https://www.apexmovement.co/coach")).toBe(true);
    expect(isUtmForwardHost("https://apexmovement.substack.com/")).toBe(true);
    expect(isUtmForwardHost("https://shop.apexmovement.com/")).toBe(true);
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

    const footerSubstack = appendEcosystemUtm(
      "https://apexmovement.substack.com/",
      "footer",
      "apex-blog",
    );
    expect(footerSubstack).toContain("utm_medium=footer");
    expect(footerSubstack).toContain("utm_campaign=apex-blog");

    const externalVenmo = "https://venmo.com/u/ryanmford";
    expect(appendPromoUtm(externalVenmo, "tip-setter", "course")).toBe(externalVenmo);
  });
});
