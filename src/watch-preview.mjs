import { createWatch, DAY_MS, nextWatchSlot, settleWatchSlot } from "./watch.mjs";

const startAt = Date.parse("2026-11-23T17:00:00Z");
const examplePolicies = {
  example: { display: true, notify: true, maxAgeMs: DAY_MS },
  unconfirmed: { display: false, notify: false, maxAgeMs: DAY_MS },
};

// Fictional inventory and costs, isolated from the live source registry.
export const exampleSearches = {
  item: {
    label: "Find a specific item",
    brief: "Vintage sterling silver locket with an oval pendant",
    mustHave: "Oval sterling silver pendant", limit: "Maximum total price", initialLimit: 100, suffix: "",
    title: "Sterling silver oval locket", source: "Example vintage shop listing",
    handoff: "Open the original shop listing and ask the seller to confirm shipping and delivery.",
    prices: [118, 94, 94, 84, 84],
  },
  rental: {
    label: "Rent an apartment",
    brief: "One bedroom in Chicago with a cat allowed",
    mustHave: "One bedroom, cats allowed, Chicago", limit: "Maximum monthly total", initialLimit: 1800, suffix: " / month",
    title: "Maple Court, unit 2B", source: "Example property manager listing",
    handoff: "Open the original listing and confirm availability and move-in costs with the property manager.",
    prices: [1880, 1760, 1760, 1650, 1650],
  },
  car: {
    label: "Buy a used car",
    brief: "Used hybrid hatchback with fewer than 65,000 miles",
    mustHave: "Hybrid hatchback, under 65,000 miles", limit: "Maximum total purchase price", initialLimit: 25000, suffix: "",
    title: "2022 hybrid hatchback", source: "Example dealer listing and written quote",
    handoff: "Open the dealership listing, confirm the written total, and arrange an independent inspection.",
    prices: [26400, 24320, 24320, 22800, 22800],
  },
  job: {
    label: "Find a job",
    brief: "Hybrid project coordinator role in Chicago",
    mustHave: "Hybrid schedule, Chicago, open application", limit: "Minimum annual salary", initialLimit: 65000, suffix: " / year",
    title: "Project coordinator", source: "Example employer career page",
    handoff: "Open the employer’s careers page to confirm the schedule and apply there.",
    prices: [63000, 68000, 68000, 72000, 72000],
  },
};

export function startPreview() {
  return createWatch({ id: "example", startAt, days: 5, perCheckMicros: 25000, maxMicros: 125000 });
}

export function runPreviewCheck(watch, category, dollars) {
  const example = Object.hasOwn(exampleSearches, category) ? exampleSearches[category] : null;
  if (!example || !Number.isSafeInteger(dollars) || dollars < 1 || dollars > 1_000_000) throw new TypeError("Invalid example brief");
  const day = watch.lastSlot + 1;
  const now = startAt + day * DAY_MS;
  const slot = nextWatchSlot(watch, now);
  if (slot.status !== "due") return { status: slot.status, watch };
  const listed = example.prices[day];
  const fit = category === "job" ? listed >= dollars : listed <= dollars;
  const outcome = day === 4 ? "partial" : "ok";
  const checks = [{ hard: true, state: outcome === "partial" ? "unknown" : fit ? "supported" : "conflict" }];
  const result = settleWatchSlot(watch, {
    key: slot.key, now, outcome,
    observedMicros: [14000, 8500, 8200, 8200, null][day],
    candidates: [{
      entityKey: `example:${category}`, sourceId: "example", observedAt: now, checks,
      ...(category === "job" ? {} : { totalPriceCents: listed * 100 }),
    }],
  }, examplePolicies);

  return {
    ...result,
    update: {
      day, listed, outcome, fit: outcome === "ok" && fit,
      reason: result.findings[0]?.reason ?? null,
    },
  };
}
