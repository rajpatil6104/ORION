# ORION risk formula — formally adopted baseline (P0)

**Status:** adopted as the project's formula on 2026-11-30. This document
settles PDF 04 OD-06 / PDF 05 DEC-05 in writing: the formula below is the
one already implemented in `ml-service/features.py` (`baseline_predict`),
not a new formula invented for this document. If a supervisor or the
project team wants a different formula (e.g. PDF 04's 5×5
Likelihood×Impact matrix or a tiered rule classifier), that is a
deliberate change to this document **and** to `features.py` — do not
change one without the other.

## The formula

Risk starts at 0 and adds points for each signal, then is clamped:

```
risk = sum of the additions below
risk = max(5, min(95, risk))          # clamped to 5–95
successProbability = 100 - risk
predictedDays = plannedDurationDays × (1 + risk / 150)
predictedDelayDays = max(0, predictedDays - plannedDurationDays)
```

| Signal | Addition |
| --- | --- |
| Behind schedule (`behindPct` = elapsed % − progress %) | `min(40, behindPct × 0.8)` |
| Average open tasks per team member ≥ 5 | +20 |
| Average open tasks per team member 3–4.9 | +10 |
| Scope changes ≥ 5 | +15 |
| Scope changes 3–4 | +8 |
| High priority | +10 |
| Manager's past on-time rate < 50% | +10 |
| Team's past on-time rate < 50% | +5 |
| Each blocked task | +5 (once, not per task — see code) |
| Pending decisions | +3 (once) |

## Risk bands

| Risk score | Risk level |
| --- | --- |
| ≥ 60 | high |
| 35–59 | medium |
| < 35 | low |

## Limits — read this before quoting a number in the viva

- This is a **transparent rule-based baseline**, not a calibrated
  probability. `successProbability` is `100 − risk`; it is not the
  output of a statistical model and must never be presented as a
  calibrated probability.
- The weights and thresholds above were chosen for the demo and have
  **not been validated** against real organisational data. They are
  reasonable on the seeded demo data; they are not evidence about real
  projects.
- The trained ML models (see `ml-service/train.py`) use the same
  features but their own learned mapping; when a trained model is
  loaded, the ML success probability replaces the baseline one (the
  baseline is still returned alongside it for comparison).
- No fixed lead time is claimed: the formula says nothing about *how
  many weeks ahead* a risk is visible. PDF 01/04's warning about
  "guaranteed 3–4-week warning" applies — do not claim it.
- Past on-time rates fall back to 50% when a manager/team has no
  finished-project history, and `behindPct` is 0 when no dates exist.
  Those fallbacks are in `features.py`, not in this document's table.
