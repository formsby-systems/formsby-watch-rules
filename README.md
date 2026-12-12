# formsby-watch-rules

**Alert rules and spending limits for saved searches.**

I built Formsby with AI coding assistance to help people find homes, cars, jobs or items. I designed watch rules for saved searches to identify new matches and price drops. I designed the watch rules to suppress repeats and stale listings, distinguish a failed check from an empty result, and cap what each watch can spend. This repository contains the decision logic. [Formsby case study](https://formsby-systems.github.io/engineering-portfolio/formsby.html)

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
| A failed run | Records the failure and sends no alerts. See the spending rule below for how the check is charged. |
| A partial run | Recorded as partial. Only evidence that fully passes its checks can alert. |
| Same day checked twice | Refused (`already_checked`). A missed day is not backfilled. |
| Spending | Each check reserves up to a per-check limit, within a total limit. A failed check is charged its observed cost when known, otherwise its reservation. If actual cost overruns the reservation, the watch stops with outcome `overrun` and sends nothing. When the total is used up: `budget_exhausted`. |

[`src/watch.mjs`](src/watch.mjs) is the core. [`src/decision-disposition.mjs`](src/decision-disposition.mjs) classifies findings as "recommended", "needs confirmation" or "excluded". The five-day [preview](src/watch-preview.mjs) and [tests](tests/watch.test.mjs) use sample listings and prices.

## Integration

The rules plan and settle a check slot. The caller fetches listings, stores state, handles billing and sends notifications. Before calling a paid source, the caller must obtain a **durable claim** on the check slot.

MIT licensed. [License](LICENSE) · [Portfolio](https://formsby-systems.github.io/engineering-portfolio/)
