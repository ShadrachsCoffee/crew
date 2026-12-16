# Team insights: readiness, suggested review ratings, weekly suggestions

*Requested by Dustin, Dec 16, 2026. The criteria and thresholds below are Dustin's defaults until the owner
confirms; every number is a setting (`settings.insights`, Admin → Settings).*

Crew already knows a lot about each person: Touchpoint timecards (late and missed clock-ins, missing clock-outs), the
schedule (positions worked, opening and closing shifts, hours), availability and preferences, shift swaps, reviews and
raise check decisions. This turns that into help for the manager. It never decides anything: no pay, role or rating
changes on its own, and every suggestion shows the numbers behind it. Managers, regionals and admins only; employees
never see it (same as reviews).

## 1. Facts per person (last 90 days)

Computed when needed, not stored. Rules in `shared/insights.ts`.

- **Shifts worked**: past shifts on days covered by a Touchpoint timecard import.
- **On time**: those shifts with no late (over 5 min) or missed clock-in flag. Disregarded flags don't count.
- **Missing clock-outs**: Touchpoint "missed clock-out" flags.
- **Positions**: shifts per position (Left/Right count as the base position; a split shift counts each position
  worked an hour or more). A position counts as **worked** after 2 shifts on it.
- **Opening and closing shifts**: the shop's earliest start or latest end that day.
- **Picked up**: shifts taken from teammates who gave them away (approved; trades are swaps and don't count).
- **Hours**: average scheduled per week over the last 4 weeks the shop had a schedule, against the hours they want (Availability).
- **Latest review**: date and average rating.

Shown on the person page ("Last 90 days").

## 2. Readiness for the next role

Shown on the person page and in every raise check, as a list of criteria with ✓ / ✗ / "no data yet", and a
suggestion: **Looks ready: recommend**, **Not yet: <the first thing missing>**, or **Not enough data yet** (fewer than
10 shifts in 90 days). The manager still decides.

| Moving up | Positions worked | On time | Missed clock-ins | Latest review (avg of 4) | Opens or closes | Shifts |
|---|---|---|---|---|---|---|
| Trainee → Barista | 3 | 90% | at most 1 | (none needed) | (none) | 20 |
| Barista → Animal | 4 | 95% | 0 | Solid (3.0) | 2 | 40 |
| Animal → Shift Leader | all the shop's | 97% | 0 | Solid (3.0) | 8 | 60 |
| Shift Leader → Assistant Manager | all the shop's | 97% | 0 | 3.25 | 20 | 60 |
| Assistant Manager → Manager | all the shop's | 97% | 0 | 3.5 | 20 | 60 |

"All the shop's" means every base position the shop used in the last 90 days. Performance by position (report cards)
joins the list once Touchpoint hourly sales are imported.

## 3. Suggested review ratings

In the review form, next to each area, what the data says, with the reason. The manager picks every rating; a
**Use suggestions** button fills only the ones with data.

- **Reliability**: needs 8+ shifts. Standout: on time 98%+ and no missed clock-ins. Solid: 93%+. Getting there: 85%+.
  Needs work: below that. Two or more missed clock-ins: Getting there at best. Missing clock-outs are mentioned.
- **Teamwork**: no rating, a fact: shifts picked up for teammates, shown only when there are some. Not picking up
  never counts against anyone (school, a second job); it isn't in readiness or To work on either.
- **Speed, Quality**: "From Touchpoint sales, once imported." No rating yet.
- Other review areas (if an admin adds some): no suggestion.

**Suggested sentences** for Strengths and To work on, tap to add: on time record, positions worked, opens/closes,
shifts picked up; lates, missing clock-outs, positions not yet worked, and the first missing readiness item.

## 4. Weekly suggestions (Dashboard)

A **Suggestions** panel for the store's manager (and regionals and admins viewing the store), at most 5 at a time (no more than 2 of a kind unless there's room),
most important first, each with **Got it** (hides it for 30 days). About crew only (not the store manager).

1. **Attendance slipping**: 2+ late or missed clock-ins in the last 30 days after none in the 60 before, and no
   open late-clock-in follow-up. *Talk before it becomes a pattern.*
2. **Hours mismatch**: scheduled at least 6 hours a week under (or over) the hours they want (3 or more people: one item listing them), averaged over the last
   4 weeks. *Too few hours is when people start looking elsewhere.*
3. **Only one person on a position**: one or no crew member worked it in 6 weeks, plus who to train (Favorite on it,
   fewer than 2 shifts there).
4. **Stalled**: a Trainee over 120 days, or 2+ "Not yet" in a row (any role but Animal, where staying is normal).
5. **Bench and leadership**: someone on the leadership bench 120+ days, or the shop has fewer than 2 Shift Leaders
   while someone is on the bench for it.
6. **Say thanks**: picked up 3+ shifts in 30 days, or 20+ shifts in 90 days with no late or missed clock-ins.

## 5. Trends on the person page

*Requested by Dustin, Dec 16, 2026.* A **Trends** panel on each person's page, updated from the same data, so the
manager sees how someone is changing, not only where they stand. Managers and above only, like the rest of the page.

- **By month (last 6 months):** shifts worked, the positions they worked, and on time (only months covered by
  Touchpoint timecards). A month with no shifts shows a dash.
- **Reviews over time:** each written review's average (1–4) and date, oldest to newest, e.g. 2.8 → 3.3 → 3.5.
- **After coaching:** for each coaching note and warning in the last 12 months, late or missed clock-ins in the 30 days
  before it against the 30 days after (or the days so far), each with the shifts in that window, e.g.
  "Verbal warning, Oct 3: 4 of 18 shifts late or missed before → 1 of 16 after". Notes from the last 7 days say
  "too soon to tell". It shows the numbers only; whether the note worked is the manager's call.

## 6. Data

Migration 0025: `suggestion_dismissals` (store, key, until, by). Settings: `settings.insights` (readiness criteria by
role, suggestion thresholds). Rules in `shared/insights.ts`; data loading in `worker/src/lib/insights.ts`.
