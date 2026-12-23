# Owner reports

*Requested by Dustin, Dec 17, 2026. Built the same day; the owner and Robby to review.*

Regional managers and admins pull a printable report to take to the owner. It brings together what Crew already measures (Touchpoint sales, orders and timecards, the schedule, team records, follow-ups, payroll and orders) into one place, with the trends and a recommendation for each shop.

## 1. Who and which shops

- **Regional managers** (their shops) and **admins** (all shops). Never store managers. Headquarters isn't a shop and is left out.
- Pick **all my shops** or **any shops** (one shop, or several to compare).
- Grades and "against the other shops" numbers are always worked out across **all the viewer's shops**, even when only some are printed, so a shop's grade doesn't change with what else is picked.
- Every print or download is audit-logged (who, which shops, when).

## 2. Period

Usually the last **13 whole Mon–Sat weeks**, the same as shop grades, compared with the 13 weeks before and (for sales and orders) the same weeks last year when there's a year of data.

**Any period** *(requested by Dustin, Dec 17, 2026)*: the Dates control (shared with the other Reports tabs) picks Last week, Last 4 weeks, Last 13 weeks, Last quarter, This quarter so far, Year to date, Last year or custom dates (a year or less), and compares it with the period before (same number of weeks; the quarter or year before), the same time last year (52 weeks back; calendar dates for quarters and years) or custom dates. Grades, numbers and recommendations are worked out for the chosen period; trends compare it with the compare period (sales as an average week), and the period's numbers show the compare period's underneath. A compare period with fewer days of sales says so. Things only known today (overdue items, people stalled, answer times, open transfers) are graded only when the period ends within the last two weeks; the leadership bench is always as of today. Short periods need fewer days before a number counts (about three quarters of the open days, at most 12). Rules in `shared/reportRange.ts`.

## 3. What's in it

1. **Headline:** the picked shops together: sales and growth, orders, average ticket, labor % and sales per labor hour, on time, comps; the grade spread (how many A, B, C…); the money at stake (labor over target and comps in dollars); and the top 3 recommendations across the shops.
2. **Shops at a glance:** one row per shop: grade and trend, sales, growth, labor %, sales per labor hour, average ticket, on time, turnover, comps.
3. **Trends:** for each shop, weekly sales, labor %, sales per labor hour and on time over 13 weeks, with the change from the first 4 weeks to the last 4 (up / down / steady; steady = within 3%, or 1 point for percentages).
4. **Comparison** (2 to 6 shops picked): the shops side by side by area and key number, with the average of all the viewer's shops.
5. **Each shop:** its grade by area, what's going well (its best numbers), and **up to 3 recommendations**, each with the numbers behind it.
6. **For upper management:**
   - **Money at stake:** labor dollars over target and comp dollars, per shop and in total. Says "not known yet" when there's no comp or timecard data, never $0.
   - **Watch list:** shops whose grade fell, or whose sales fell 5%+ from the first 4 weeks to the last 4.
   - **Learn from:** the best shop in each area, to ask what it does. Only shops at an A or B in that area.
   - **Leadership bench:** people marked ready for the next role, by shop, and shops with nobody on the bench.
   - **Over capacity:** rush hours where Hot Bar or Middle has more drink work than the station caps allow (more people won't help; a layout or equipment question).
   - **Weakest day part:** each shop's least efficient part of the week (sales per labor hour by day and Open / Mid / Close).

7. **Money and people** *(added Dec 17, 2026)*: per shop, discounts and comps (dollars and % of sales, from the Touchpoint feed), labor off the schedule (clocked in early, out late or on days nobody was scheduled; Reports → Labor shows who), overtime at 1.5×, people hired and people who left in the period.

A **Download CSV** gives one row per shop with every number, for a spreadsheet.

## 4. Recommendations

Written by Crew from rules, not by AI, so they are the same every time and nothing leaves Crew. Each one:
- comes from a number that scored low (under 70 of 100) or a trend going the wrong way,
- says the number, the shop's target or the average of the other shops (leaving this one out), and one concrete next step that uses what Crew already has (auto-schedule's labor target, Station workload, attendance, the training tracker, raise checks…),
- is ranked by the area's weight and how far behind the number is. Up to 3 per shop; the top 3 across all picked shops lead the report, one per kind, naming the other shops that share it ("also Oxford, Hilltop").
- is skipped when a number graded against the other shops is within 5% of their average (or 1 point for percentages): a tight spread can score low without anything being wrong.

Also: labor off the schedule of $100+ and 3%+ of labor, and a team shrinking (3+ left, more than were hired). From the 13 weeks: weekly sales down 5%+, labor % up 2+ points or on time down 3+ points (first 4 weeks vs the last 4), and a shop with 3+ rush hours a week over a station's capacity (more people won't help there).

They are suggestions for a conversation, not judgments. Numbers without enough data are left out, never guessed.

## 5. Not included

- Wages per person and anything from coaching notes or reviews' text (the report may be handed around).
- People's names, except on the leadership bench (people marked ready, which is good news).

Rules in `shared/ownerReport.ts`; data from `shopGrades(…, { extras: true })` in `worker/src/lib/shopGrades.ts`; API `GET /api/reports/owner?storeIds=…` (printing and CSV logged by `POST /api/reports/owner/printed`); page at `/print/owner-report?stores=1,4` (Regional overview → Owner report, and in the Regional menu). Trends need 8 weeks of sales; the demo shops have 6, so they show Not enough weeks.
