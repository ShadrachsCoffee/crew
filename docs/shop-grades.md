# Shop grades and employee scorecards

*Requested by Dustin, Dec 17, 2026. Weights decided by Dustin; targets are placeholders. Built Dec 17, 2026 (scorecards and grades; the shop check-in is still to come). Confirm with Robby (letter grades are new in the design system) and the owner (questions in the owner guide: weights, whether store managers see their grade, targets, check-in contents).*

Two views of the same Touchpoint and Crew data:

1. **Shop grades** for Regional Managers (their shops) and Admins: a letter grade per shop, per area and overall, for quick comparison. Shown on the Regional overview and the Shop report.
2. **Employee scorecards** for the store manager, regional and admins: each person against their shop's average, with labels, never a letter.

## 1. Shop grades

### Rule: grade what the manager controls
A shop's location decides most of its sales, so sales are graded on **growth against the shop's own history**, never on dollars. Every other measure is something a good manager can move.

### Areas and weights (admins can change them in Settings → Rules)

| Area | Weight | Measures |
|---|---|---|
| **People** | 30% | Turnover per year (people who left ÷ average team size, rolling 12 months); new hires lost within 90 days; Trainee → Barista median days; people stalled (Trainees past 90 days, Baristas past 6 months); leaders grown and the leadership bench; training test retakes |
| **Sales and guests** | 20% | Sales growth vs the same weeks last year (vs recent weeks until a year exists); order count (traffic) growth; average ticket and add-on rate vs the chain; ring time vs the chain |
| **Cost control** | 20% | Labor cost % vs the shop's target; sales per labor hour vs the chain; comps and unpaid orders as % of sales |
| **Reliability** | 15% | On time; no clock-ins; missed clock-outs; short-handed rush hours (Station workload) |
| **Manager follow-through** | 15% | Schedules published on time; payroll finalized on time; time off, swaps and availability answered; follow-ups, reviews and raise checks done on time; attendance reviewed; warehouse orders on time and transfers sorted out |

Warehouse ordering as a % of sales is **not** used: it can't be measured accurately enough (decided by Dustin, Dec 17, 2026).

### Placeholder targets (admins can change them)

| Measure | Full marks | Failing |
|---|---|---|
| Turnover per year | 60% or less | 150% or more |
| New hires lost within 90 days | 15% or less | 50% or more |
| Trainee → Barista median | 45 days or less | 120 days or more |
| People stalled | none | 3 or more |
| On time | 97% or more | 85% or less |
| No clock-ins | 0.5% of shifts or less | 3% or more |
| Missed clock-outs | 1% of shifts or less | 5% or more |
| Labor cost % | at or under the shop's target | 4 points over |
| Comps and unpaid orders | 3% of sales or less | 8% or more |
| Schedules and payroll on time | every one | 2+ late in the period |
| Requests answered | within 2 days | 5+ days on average |
| Chain measures (ticket, add-ons, ring time, sales per labor hour, sales and traffic growth) | top tenth of shops | bottom tenth |

### How a grade is worked out
- Each measure gets a score from 0 to 100 between its failing and full-marks points. Measures in an area are averaged into the area score; areas are combined by their weights into the overall score.
- Letters: **A** 90+, **B** 80–89, **C** 70–79, **D** 60–69, **F** under 60.
- Period: the last 13 weeks (turnover: 12 months). A **trend arrow** compares with the 13 weeks before.
- A measure without enough data is left out and the rest are re-weighted, so a shop isn't punished for missing data. **A letter needs numbers in at least 4 of the 5 areas** (Dec 23, 2026); with fewer the shop shows no grade and isn't in any average. A shop with under 4 weeks of data shows **New**.
- Small numbers: turnover at a small team swings a lot; with fewer than 3 people leaving in 12 months, People shows its numbers with "few departures" next to the grade.
- Every letter opens the numbers behind it. No texts, no automatic action: grades help the regional decide where to spend time.

### Shop check-in (built Dec 21, 2026 as monthly shop evaluations)
Regionals and admins print a **shop evaluation**, walk the shop with the manager, and enter the results into Crew. See `shop-evaluations.md`. It isn't part of the A–F grade yet; it feeds the owner's monthly bonus score (to build).

## 2. Employee scorecards

On each person's page (Team → name) and in raise checks, for the store manager, the regional and admins. Employees don't see it in v1 (CLAUDE.md feature 8); it's a permission setting so that can change.

- **At the register** (people who ring orders): orders, average ticket, add-on rate, food, items per order, ring time.
- **By position:** hours at each position and rush-hour pace (an estimate, marked as one).
- **Reliability:** on time, late, no clock-ins, missed clock-outs.
- Each measure says **Ahead**, **On par** or **Behind** the shop, with both numbers; **Not enough data yet** below the minimums (50 orders, 10 rush hours).
- A one-line summary: up to 2 strengths and 1 thing to work on.
- A monthly trend.
- **No letter grade for people:** their data is uneven by position, partly estimated, and depends on when they work. A letter would look more certain than it is.

## 3. As built (Dec 17, 2026)

- **Where:** a Shop grades panel on the Regional overview (every letter opens its numbers, with the target or "against the other shops" and why anything is left out) and a Grade column on the Shop report. API `GET /reports/grades`; regionals (their shops) and admins only, never store managers.
- **How grades work** (bottom of Reports → Shops, Dec 17): the weights and how each number is scored, read-only for regionals, from the live settings.
- **Settings → Rules → Shop grades** (admins only): area weights and every target band, plus the labor target used when a shop has none in its auto-schedule rules (25%). Saved with the other rules (audit-logged).
- **Data:** People from the Manager report's By store numbers (12 months to the period's end; turnover only with an average team of 3+, new hires lost counts only people hired at least 90 days before the period's end, after 3 of them, retakes after 5 tests). Sales growth against the same weeks last year (364 days back) when that year has 90% of the days, else the 13 weeks before. Register numbers, labor and sales per labor hour need 12 days of data; on time and no clock-ins need 20 shifts on days with timecards. Follow-through counts late schedules, late payroll and late orders in the period, only when the shop used Crew for the whole period or its last 4 weeks (orders: since its first Crew order), so nothing on record isn't a perfect score; answer times, overdue items, attendance flags waiting and transfers not sorted out are today's numbers. Shops that don't order from the warehouse aren't scored on orders.
- **Trend:** the arrow compares only the numbers both periods have, so a number that's new this period can't look like a drop. It needs a 3-point move (`trendPoints`), and 4 areas in common. Every screen shows that change in points ("down 5 points"), never the two scores side by side, since they can be built from different numbers. Scores are shown rounded down so the number always fits its letter.
- **Comps** *(added Dec 17, 2026)*: unpaid orders, valued at their menu price, as a % of net sales, from the Touchpoint feed (`touchpoint_feed_days.comp_cents`, migration 0028); needs 12 complete feed days; graded against the other shops (lower is better). In the week of Dec 8 shops ran 4% to 10.6%. Discounts on paid orders are saved too but not graded: they ran a steady 6–9% everywhere, which looks company-wide (loyalty, promos), not the manager's doing. Shops with only uploaded files have no comps number.
- **Short-handed rush hours** *(added Dec 17, 2026)*: in the shop's rush hours (its busiest 30% of weekday-hours by drinks, from Station workload), the share of hours with sales where fewer people were on the clock than Hot Bar and Middle need plus one for Window, with 15 minutes of slack. Needs 20 such hours and Station workload data; graded against the other shops, since the people-needed numbers depend on station timings that still need checking against real shops.
- **Scorecards:** `GET /store-data/person/:id`, the same people who can open the person's record (never their own). Last 13 whole weeks. Register numbers after 50 orders, rush pace after 10 rush hours at a position (and 4 hours there), on time after 8 shifts with timecards. Within 5% of the shop (3 points for percentages, 5% for pace) is On par. The person page's Trends panel already shows the monthly view.

## 4. Printouts (requested by Dustin, Dec 17, 2026)

Both open without the menu (`/print/...`), print with the browser on letter paper (which can also save a PDF), carry "Printed by … on …" and "Confidential", and are written to the audit log (`action = 'print'`) when Print is pressed.

- **Check-in sheet** (person page → Check-in sheet): for the sit-down with the employee. The scorecard (only numbers with enough data), shifts and positions in 90 days, on time and late or missed clock-ins, the latest review (ratings, strengths, what to work on, goals), and lines for what's going well, what to work on next and anything they need, with two signature lines. **Safe to show the person:** no wages, coaching notes or warnings, readiness suggestion, follow-up notes or other people. Same people as the record (store manager, regional, admins; never their own). Employees still don't see scorecards or reviews in Crew; whether the sheet may be handed to them is the owner's call (until then it's the manager's copy).
- **Store summary** (Store data → Print summary): one page for the shop. Sales, orders, average ticket, sales per labor hour, labor %, on time vs before; week by week; the 5 busiest hours; most and least efficient shifts; the team's on time and late or missed clock-ins. **No wages or labor dollars, and no names** unless the manager ticks "Include top people by position" (logged as printed with people). Store managers, regionals and admins; not covering Assistant Managers.

Rules in `shared/shopGrades.ts` and `shared/scorecard.ts`; data gathering in `worker/src/lib/shopGrades.ts` and `worker/src/lib/storeData.ts`.
