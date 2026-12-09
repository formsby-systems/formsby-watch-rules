# formsby-watch-rules

**The rules that decide when a "keep watching this for me" service should tap you on the shoulder, and when it should stay quiet.**

A watch service has two ways to fail: it spams you with repeats and stale listings, or a broken source makes "nothing found" look like "nothing exists". These rules, written for [Formsby](https://formsby-systems.github.io/engineering-portfolio/formsby.html) (describe a home, car, job or item once; it keeps checking), handle both. This repo is the decision logic only: no network calls, no real listings, 295 lines you can read in ten minutes.

## Run it (no dependencies, a few seconds)

```sh
git clone https://github.com/formsby-systems/formsby-watch-rules.git
cd formsby-watch-rules
node --test tests/watch.test.mjs
```

Expected: **7 tests pass, 0 fail.**

## The rules, in plain terms

| Situation | What the code does |
|---|---|
| First successful check | Sets a **baseline**. Findings are recorded but no alert is sent, so you are not buzzed about everything that already existed. |
| A new match, or a lower price | Alerts. A price drop must be at least **$5 and at least 5% of the previous price** (whichever bar is higher). A $3 change is noise. |
| The same listing twice in one check | One finding, not two. |
| Old evidence, future-dated evidence, a source not approved for alerts, or a requirement still "unknown" | Never opens an alert. |
| Two observations that disagree at the same moment | Suppressed until they agree (`needs_confirmation`). |
| A failed run | Recorded as failed; no alerts; it is charged its reserved budget. A broken source is not recorded as "no matches". |
| A partial run | Recorded as partial. Only evidence that fully passes its checks can alert. |
| Same day checked twice | Refused (`already_checked`). A missed day is not backfilled. |
| Spending | Each check reserves up to a per-check limit, within a total limit. A failed check is charged its observed cost when known, otherwise its reservation. If actual cost overruns the reservation, the watch stops with outcome `overrun` and sends nothing. When the total is used up: `budget_exhausted`. |

[`src/watch.mjs`](src/watch.mjs) is the core. [`src/decision-disposition.mjs`](src/decision-disposition.mjs) turns requirement checks into "recommended", "needs confirmation" or "excluded". [`src/watch-preview.mjs`](src/watch-preview.mjs) runs a five-day fictional lifecycle for four example searches (an item, a rental, a used car, a job) with invented prices, and [`tests/watch.test.mjs`](tests/watch.test.mjs) checks everything above.

## What this does not show
It does not fetch anything, read real listings, send notifications, bill anyone or store state. The caller must obtain a **durable claim** on a check slot before calling any paid source; this code only plans and settles a slot. It is a verified set of rules, not a live service. Formsby's free first check is public and its paid daily watch is built but not on sale (checkout off). Tests use fictional data only.

## Who wrote what
AI coding tools wrote most of this code. I specified the rules (baseline first, a real price-drop bar, never alert on stale or incomplete evidence, hard spending limits), decided what counts as an alert, and reviewed the tests. MIT licensed; see [LICENSE](LICENSE).

Part of my [portfolio](https://formsby-systems.github.io/engineering-portfolio/).
