import { decisionDisposition } from "./decision-disposition.mjs";

export const DAY_MS = 86_400_000;
const maxCost = 50_000_000;
const safeTime = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
const validCost = (value) => Number.isSafeInteger(value) && value >= 0 && value <= maxCost;
const entityPattern = /^[a-z0-9][a-z0-9:_-]{0,95}$/;

export function createWatch({ id, startAt, days, perCheckMicros, maxMicros }) {
  if (!entityPattern.test(id ?? "") || !safeTime(startAt) || !Number.isInteger(days) || days < 1 || days > 30
    || !safeTime(startAt + days * DAY_MS) || !validCost(perCheckMicros) || perCheckMicros <= 0
    || !validCost(maxMicros) || maxMicros < perCheckMicros) throw new TypeError("Invalid watch limits");
  return { id, startAt, days, endsAt: startAt + days * DAY_MS, perCheckMicros, maxMicros,
    stopped: false, baselineReady: false, lastSlot: -1, receipts: [], alertHistory: [], notifications: [] };
}

export function stopWatch(watch) {
  return watch.stopped ? watch : { ...watch, stopped: true };
}

export function nextWatchSlot(watch, now) {
  if (!safeTime(now)) throw new TypeError("Invalid observation time");
  if (watch.stopped) return { status: "stopped" };
  if (now >= watch.endsAt) return { status: "ended" };
  if (now < watch.startAt) return { status: "waiting" };
  const day = Math.floor((now - watch.startAt) / DAY_MS);
  if (day <= watch.lastSlot) return { status: "already_checked" };
  const total = watch.receipts.reduce((sum, receipt) => sum + receipt.debitedMicros, 0);
  const reservedMicros = Math.min(watch.perCheckMicros, watch.maxMicros - total);
  if (reservedMicros <= 0) return { status: "budget_exhausted" };
  // A skipped day is not backfilled. Reserve the returned key before retrieval in a durable worker.
  return { status: "due", day, key: `${watch.id}:${day}`, reservedMicros };
}

function usableObservation(candidate, sourcePolicies, now) {
  if (!candidate || !entityPattern.test(candidate.entityKey ?? "") || typeof candidate.sourceId !== "string"
    || !Object.hasOwn(sourcePolicies, candidate.sourceId) || !safeTime(candidate.observedAt)
    || !Array.isArray(candidate.checks)) return null;
  const policy = sourcePolicies[candidate.sourceId];
  if (!policy?.display || !policy.notify || !Number.isSafeInteger(policy.maxAgeMs) || policy.maxAgeMs <= 0
    || candidate.observedAt > now || now - candidate.observedAt > policy.maxAgeMs) return null;
  const price = candidate.totalPriceCents;
  if (price !== undefined && (!Number.isSafeInteger(price) || price <= 0)) return null;
  return { entityKey: candidate.entityKey, sourceId: candidate.sourceId, observedAt: candidate.observedAt,
    totalPriceCents: price, disposition: decisionDisposition(candidate.checks) };
}

function notable(previous, price) {
  if (!previous) return "new_match";
  const prior = previous.totalPriceCents;
  return prior !== undefined && price !== undefined && prior - price >= Math.max(500, Math.ceil(prior / 20))
    ? "lower_price" : null;
}

// Pure planning/settlement. The caller must own a durable claim before calling a provider.
export function settleWatchSlot(watch, { key, now, outcome, observedMicros, candidates = [], notificationLimit }, sourcePolicies) {
  const slot = nextWatchSlot(watch, now);
  if (slot.status !== "due" || slot.key !== key) return { status: "not_committed", watch };
  if (!["ok", "partial", "failed"].includes(outcome) || (observedMicros !== null && !validCost(observedMicros))) {
    throw new TypeError("Invalid check receipt");
  }
  const overrun = observedMicros !== null && observedMicros > slot.reservedMicros;
  const receipt = {
    key, day: slot.day, outcome: overrun ? "overrun" : outcome,
    observedMicros, debitedMicros: observedMicros ?? slot.reservedMicros,
  };
  const alertHistory = new Map(watch.alertHistory.map((previous) => [previous.entityKey, previous]));
  const findings = [];
  const byKey = new Map();
  if (!overrun && outcome !== "failed") {
    for (const candidate of candidates) {
      const current = usableObservation(candidate, sourcePolicies, now);
      if (!current) continue;
      const previous = byKey.get(current.entityKey);
      if (!previous || previous.observedAt < current.observedAt) {
        byKey.set(current.entityKey, current);
      } else if (previous.observedAt === current.observedAt
        && (previous.disposition !== current.disposition || previous.totalPriceCents !== current.totalPriceCents)) {
        byKey.set(current.entityKey, { ...previous, disposition: "needs_confirmation" });
      }
    }
    for (const { disposition, ...current } of byKey.values()) {
      if (disposition !== "recommended") continue;
      const reason = notable(alertHistory.get(current.entityKey), current.totalPriceCents);
      if (!reason) continue;
      alertHistory.set(current.entityKey, current);
      findings.push({ id: `${key}:${current.entityKey}`, day: slot.day, reason, ...current });
    }
  }
  const notifications = watch.baselineReady ? findings.slice(0, notificationLimit) : [];
  return {
    status: "committed", receipt, findings, notifications,
    watch: { ...watch, lastSlot: slot.day, stopped: overrun || watch.stopped,
      baselineReady: watch.baselineReady || (!overrun && outcome === "ok"),
      receipts: [...watch.receipts, receipt], alertHistory: [...alertHistory.values()],
      notifications: [...watch.notifications, ...notifications] },
  };
}

export function estimateWatchCost(watch, futureChecks) {
  if (!Number.isInteger(futureChecks) || futureChecks < 1 || futureChecks > 30) throw new TypeError("Invalid estimate window");
  const samples = watch.receipts.filter(({ outcome, observedMicros }) => outcome === "ok" && observedMicros !== null);
  if (!samples.length) return null;
  const sum = samples.reduce((total, receipt) => total + receipt.observedMicros, 0);
  return { sampleCount: samples.length, futureChecks,
    projectedDirectMicros: Math.ceil(sum * futureChecks / samples.length) };
}
