# Owner

*Requested by Dustin, Dec 21, 2026. Built Dec 21, 2026; the owner and Robby to review.*

The owner needs insight into his regional managers, store managers and shops, without the day-to-day: no schedules, time off, timesheets, attendance, payroll or orders.

## 1. Who

- **Owner** is an access level of its own. There is **one** owner; a second is refused until the first's access is changed.
- **Admins set it** (Team → Add team member, or a person's Edit). The owner is placed at **Headquarters**, with no shop role. He's added before anyone else.
- He is **never texted** (like regionals); everything is in Crew.

## 2. What he can do

| He can | He can't |
|---|---|
| See every shop, person, wage, review, coaching note, training record and report | Approve or decide anything (time off, raises, swaps, admin time) |
| Do **shop evaluations** whenever he drops in, and correct his own for 7 days | Write reviews or coaching notes, change people, roles or wages |
| Change the **Shop bonus rules** (points, cut-offs, fines, teams) | Log bonus fines, complaints or labor grades (the regionals do; `docs/shop-bonus.md`) |
| Choose the **weekly verse** | See schedules, time off, timesheets, attendance, payroll, orders or store settings |
| **Print** any page | |

On the server the owner is checked as an admin, and `worker/src/lib/owner.ts` blocks the shop day-to-day pages and every change except the ones above (tests in `test/owner.test.ts`). Hiding the buttons is only for a clean page.

## 3. His menu

- **Overview**: four tiles (shops and their average grade, shops evaluated this month, leadership bench, bonus standings), **Worth a look** (up to 5, from rules with their numbers: shops graded D or F, a grade down 5 or more points, no evaluation in 45 days, items scored 1 in the last month, complaints not won back), the bonus standings, and the shops table.
- **Shops**: one row per shop (grade with trend, this month's bonus score, last evaluation, weakest grade area) for any period. A shop opens its page: the grade and why, its evaluations, its people (each opens their page), and buttons for **Evaluate this shop**, **Bonus card** and **Store data**.
- **Leaders**: **regional managers** (shops, average grade, shops evaluated this month, raise requests waiting and the oldest), **store managers** (the Manager report: growing people, keeping people, follow-through), and the **leadership bench**.
- **Shop bonus**: moved here from the regional's menu. Regionals open it from **Shop evaluations** (a Shop bonus button) and from **Needs you** when a complaint is open.
- **Shop evaluations**, **Reports** (Shops, Owner report, Managers, Labor, Promos & hours; not Payroll or Orders), **Weekly verse**.
- **Find a person** on Overview, Shops and Leaders: anyone at the shops, current or former, opens their page (scorecard, readiness, reviews, coaching notes, training, wage, history), read-only.

Every page has a date picker where dates matter (the same choices as Reports: last week to last year, or custom) and **Print**; prints are audit-logged.

## 4. Regional manager report

*Requested by Dustin, Dec 21, 2026.* Like the Manager report is about store managers, this one is about regional managers: **Reports → Regional managers** and the top of **Leaders**. Admins and the owner only; regionals never see it. Any period, compared with the one before, with Print and **What to do** (up to 3, from rules, with their numbers). Per regional:

| Column | What it counts |
|---|---|
| Shop grade | The average of their shops' grades for the period (new shops left out) |
| Evaluations | Shop-months with an evaluation, of every shop in every month that **ended** in the period (a month still going isn't counted; one per shop per month), and how many they did themselves |
| Raise decisions | Requests from their shops decided in the period: median days from request to decision; waiting now and the oldest |
| Admin time | Store managers' admin time weeks they approved: median days after the week ended |
| Late schedules / Late payroll | Share of schedule weeks and pay periods at their shops that missed the deadline |
| Hired · left | People hired and people who left at their shops, and how many left within 90 days |
| Bench | Ready for the next role at their shops now |

What to do flags: evaluations under 80%, a raise request waiting over 7 days (or a median over 7 days), 20% or more late schedules or payroll, and shops averaging below 70. Rules in `shared/regionalStats.ts`.
