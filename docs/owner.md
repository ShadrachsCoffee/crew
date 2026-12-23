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

- **Overview**: four tiles (shops and their average grade, shops evaluated this month, leadership bench, bonus standings), **Worth a look** (up to 7, from rules with their numbers: the three lowest grades one by one and any other D or F shops on one line, a grade down 5 or more points, no evaluation in 45 days, items scored 1 in the last month, complaints not won back), the bonus standings, and the shops table.
- **Shops**: one row per shop (grade with trend, this month's bonus score, last evaluation, weakest grade area) for any period. A shop opens its page: the grade and why, its evaluations, its people (each opens their page), and buttons for **Evaluate this shop**, **Bonus card** and **Store data**.
- **Leaders**: **regional managers** (shops, average grade, shops evaluated this month, raise requests waiting and the oldest), **store managers** (the Manager report: growing people, keeping people, follow-through), and the **leadership bench**.
- **Shop bonus**: moved here from the regional's menu. Regionals open it from **Shop evaluations** (a Shop bonus button) and from **Needs you** when a complaint is open.
- **Monthly letter**: last month on one page (§5).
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

## 5. More insight for the owner *(requested by Dustin, Dec 21, 2026; the owner to review)*

All from rules with their numbers, never AI and never a judgment of a person. Rules in `shared/ownerInsights.ts`; data from `worker/src/routes/owner.ts` (`/api/owner/*`, admins and the owner).

| Where | What |
|---|---|
| **Monthly letter** (menu; a notice on Overview the first 7 days of each month) | Last month on one printable page: sales (vs the same month last year once that's in Crew), labor % range, grades that moved 5+ points, the bonus winner, evaluations done and items scored 1, hired, left (and within 90 days), promotions, raises (promotions included) and what they add to pay in a year at each person's usual hours, the same count and math as Reports → Labor, the bench, and a table per shop. Earlier months with the arrows. |
| **Overview → Where to drop in** | Up to 5 shops where a surprise visit counts most: no evaluation in 30+ days (or never), graded under 70, grade falling, items scored 1 last visit, complaints not won back. Each has **Print sheet**. |
| **Overview → People to thank** | Promoted in the last 30 days, a work anniversary in the next 30, picked up shifts for teammates, on time for every shift in 90 days, a Standout review in the last 60 days (thresholds from `settings.insights`). A name opens a card with why and **Send a thank-you from Crew** *(Dustin, Dec 21, 2026)*: he writes a note (up to 300 characters) and Crew texts it from Crew's own number, so his stays private, signed "— his name, Shadrach's Coffee. Replies to this number aren't read." One-way for now (replies coming back into Crew may come later). Owner only, one per person a day, saved in the Text log and the audit log; once he's texted someone they come off the list for 30 days. He can also **clear someone off the list** without thanking them (the × beside a name, or Clear from list on the card; no reason asked, Dustin, Dec 21, 2026): they stay off for 30 days, and it's in the audit log. Below it, their phone number with **Text** and **Copy number** (these share his own number) and a link to their page. |
| **Leaders → Who could step in** | Per shop: the manager (time as manager, from the promotion into it), Assistant Managers (ready if on the bench), Shift Leaders; **Someone ready / Nobody ready yet / Nobody in line**. |
| **Leaders → At risk of leaving** | People with the patterns that come before people quit: wanting 6+ more hours than scheduled, late or missed clock-ins rising, a Trainee past the stalled mark, a raise check 2+ weeks overdue, "not yet" 3 times in a row. One signal is **Watch**, two or more **At risk**. Counts per shop, a conversation starter for the store manager. |
| **Leaders → Do evaluators score the same way?** | When two people evaluate the same shop in the same month, their category grades side by side and how far apart they are (over 1 point is worth a talk about how items are scored). |
| **Shops → Yearly targets** | The owner sets sales growth, labor % and turnover targets for the year, for every shop or one shop (audit-logged; the only other thing he changes). Year to date against the target, ✓ or ✗. Turnover is counted the Manager report's way everywhere (`storeTurnover`), and labor % needs 12 days of timecards. |
| **Shops → Evaluations by shop** | Each shop's average evaluation score by month (the last 6) and by category, colored. |
| **Pay cost** | The letter's raises line; Shops links to Reports → Labor for overtime, raises and their yearly cost, and average pay by role. |
| **Shop bonus → Quarter → Payout estimate** | Once amounts are set in **Change the rules → Bonus amounts** (per person per quarter at a perfect score, by role, plus the winning team's extra per month won): each shop's people × amount × the quarter average, new hires prorated. Regionals, admins and the owner; an estimate only, payroll applies the final rules. |
