import assert from "node:assert/strict";
import test from "node:test";
import { createWatch, DAY_MS, estimateWatchCost, nextWatchSlot, settleWatchSlot, stopWatch } from "../src/watch.mjs";
import { exampleSearches, runPreviewCheck, startPreview } from "../src/watch-preview.mjs";

const epoch = Date.parse("2026-11-23T17:00:00Z");
const newWatch = (options = {}) => createWatch({ id: "test", startAt: epoch, days: 5, perCheckMicros: 200, maxMicros: 1000, ...options });
const sources = {
  partner: { display: true, notify: true, maxAgeMs: 1000 },
  displayOnly: { display: true, notify: false, maxAgeMs: 1000 },
};
const at = (day) => epoch + day * DAY_MS;
const candidate = (day, overrides = {}) => ({ entityKey: "locket:42", sourceId: "partner", observedAt: at(day),
  checks: [{ hard: true, state: "supported" }], totalPriceCents: 10000, ...overrides });
const commit = (watch, day, candidates = [], overrides = {}) =>
  settleWatchSlot(watch, { key: `test:${day}`, now: at(day), observedMicros: 100, outcome: "ok", candidates, ...overrides }, sources);

test("a free baseline reports a finding without emitting the initial or duplicate alert", () => {
  const first = commit(newWatch(), 0, [candidate(0), candidate(0)]);
  assert.equal(first.findings.length, 1);
  assert.deepEqual(first.notifications, []);
  const second = commit(first.watch, 1, [candidate(1)]);
  assert.deepEqual(second.notifications, []);
  assert.equal(commit(second.watch, 1).status, "not_committed");
  assert.equal(second.watch.receipts.length, 2);
});

test("alerts on a newly qualified option or material price drop, not a small change", () => {
  const first = commit(newWatch(), 0);
  const second = commit(first.watch, 1, [candidate(1), candidate(1)]);
  assert.deepEqual(second.notifications.map(({ reason }) => reason), ["new_match"]);
  const third = commit(second.watch, 2, [candidate(2, { totalPriceCents: 9700 })]);
  assert.equal(third.notifications.length, 0);
  const fourth = commit(third.watch, 3, [candidate(3, { totalPriceCents: 9500 })]);
  assert.equal(fourth.notifications[0].reason, "lower_price");
  assert.equal(fourth.notifications[0].id, "test:3:locket:42");
});

test("a missed or failed first run cannot turn the first successful report into an alert", () => {
  const failed = commit(newWatch(), 0, [], { outcome: "failed" });
  for (const watch of [newWatch(), failed.watch]) {
    const baseline = commit(watch, 1, [candidate(1)]);
    assert.equal(baseline.findings.length, 1);
    assert.deepEqual(baseline.notifications, []);
    assert.equal(baseline.watch.baselineReady, true);
    const later = commit(baseline.watch, 2, [candidate(2, { entityKey: "locket:43" })]);
    assert.equal(later.notifications.length, 1);
  }
});

test("old, future, unapproved, and incomplete evidence never opens alerts", () => {
  const now = at(1);
  const first = commit(newWatch(), 1, [
    candidate(1, { observedAt: now - 1001 }), candidate(1, { observedAt: now + 1 }),
    candidate(1, { sourceId: "displayOnly" }), candidate(1, { sourceId: "unapproved" }),
    candidate(1, { checks: [{ hard: true, state: "unknown" }] }),
  ], { outcome: "partial" });
  assert.equal(first.receipt.outcome, "partial");
  assert.equal(first.notifications.length, 0);
  assert.equal(estimateWatchCost(first.watch, 30), null);
  const failed = commit(first.watch, 2, [candidate(2)], { outcome: "failed", observedMicros: null });
  assert.equal(failed.notifications.length, 0);
  assert.equal(failed.receipt.debitedMicros, 200);
});

test("time, cost, stop and replay guards keep checks bounded", () => {
  const start = newWatch({ maxMicros: 240, days: 3 });
  assert.equal(nextWatchSlot(start, epoch - 1).status, "waiting");
  assert.equal(nextWatchSlot(start, at(3)).status, "ended");
  assert.equal(nextWatchSlot(stopWatch(start), at(1)).status, "stopped");
  const missed = nextWatchSlot(start, at(2));
  assert.equal(missed.key, "test:2");
  const first = commit(start, 0, [], { observedMicros: null });
  assert.equal(nextWatchSlot(first.watch, at(1)).reservedMicros, 40);
  const overrun = commit(first.watch, 1, [candidate(1)], { observedMicros: 41 });
  assert.equal(overrun.receipt.outcome, "overrun");
  assert.equal(overrun.notifications.length, 0);
  assert.equal(nextWatchSlot(overrun.watch, at(2)).status, "stopped");
  const exhausted = commit(first.watch, 1, [], { observedMicros: 40 });
  assert.equal(nextWatchSlot(exhausted.watch, at(2)).status, "budget_exhausted");
});

test("more recent unresolved evidence and tied price disagreements suppress an alert", () => {
  const olderFit = candidate(1, { observedAt: at(1) - 1 });
  const latestUnknown = candidate(1, { checks: [{ hard: true, state: "unknown" }] });
  for (const rows of [[olderFit, latestUnknown], [latestUnknown, olderFit],
    [candidate(1), candidate(1, { totalPriceCents: 9000 }), candidate(1)]]) {
    assert.equal(commit(newWatch(), 1, rows).notifications.length, 0);
  }
});

test("all preview categories run the same lifecycle without external calls", () => {
  for (const [category, example] of Object.entries(exampleSearches)) {
    let watch = startPreview();
    const events = [];
    for (let index = 0; index < 5; index += 1) {
      const run = runPreviewCheck(watch, category, example.initialLimit);
      assert.equal(run.status, "committed");
      events.push(...run.notifications.map(({ reason }) => reason));
      watch = run.watch;
    }
    assert.deepEqual(events, category === "job" ? ["new_match"] : ["new_match", "lower_price"]);
    assert.equal(runPreviewCheck(watch, category, example.initialLimit).status, "ended");
    assert.deepEqual(estimateWatchCost(watch, 30), { sampleCount: 4, futureChecks: 30, projectedDirectMicros: 291750 });
  }
});
