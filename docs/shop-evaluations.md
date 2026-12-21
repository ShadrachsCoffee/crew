# Monthly shop evaluations

*Requested by Dustin, Dec 21, 2026, from the owner's **Franchise Evaluation Scorecard** and **Shop Bonus Program**. Built Dec 21, 2026 on `dustin-1221`. The 1 / 3 / 5 descriptions, the added items, the timed-car cut-offs and the fine points are drafts for the owner to approve. Rules in `shared/evaluations.ts`.*

## 1. What it is
Every month a Regional Manager (their shops) or an Admin visits each shop, scores it on a printed sheet, and enters the results in Crew. The evaluation is kept with its history. It replaces the owner's paper scorecard and is the "shop check-in" that `shop-grades.md` left to build.

## 2. The sheet
The owner's scorecard, regrouped under the owner's bonus categories so one visit grades four of them:

| Section | Items | Bonus |
|---|---|---|
| **Linebusting** | Linebusters out at the rush; Linebusters moving ★; Time in line (timed cars) ★; Sandwich boards out | yes |
| **Hustle / speed** | Morning rush pace per car ★; Working at the speed needed ★; Number of people matches the need | yes |
| **Shop culture** | Proper greeting; Drink built right, tastes right; Music heard at the window; Proper music inside; Proper attire; *Energy and teamwork (new)* | yes |
| **Health code** | General cleanliness; *Charts done every day since the last visit; Sanitizer fresh and at strength; Food and milk labeled and dated; Hand sink stocked and clear; Fridges at temperature (all new)* | yes |
| **Outside** | General appearance; Building and glass ★; Drive lanes; Landscaping | **no**: much of it is the owner's to fix, not the team's |

- Each item: **1** Fail · **2** Weak · **3** Average · **4** Good · **5** Great, or **N/A**. A **star** marks a 5 that was amazing (on the items the owner starred).
- **What a 1, 3 and 5 look like** is printed under every item, so different evaluators score the same shop the same way.
- **Timed cars:** cars in line on arrival, and up to 3 cars timed from order to window. Crew suggests the Time in line score from the average (5 under 3:00, 4 under 4:00, 3 under 5:00, 2 under 6:30, else 1; `settings.evaluations.carSeconds`).
- **Fines seen during the visit:** phone / distraction and dress code, counted. Each is worth `settings.evaluations.finePoints` (2) off the shop's monthly bonus score. Complaints not won back aren't seen on a visit; they need a complaint log (not built).
- **Wrap-up:** what the shop is doing well, what must improve and by when, notes, and signature lines.
- **Crew fills in** the shop, evaluator, store manager, everyone on the schedule that day with their positions and times, items that scored 1 or 2 last time (check again), and open evaluation follow-ups. The visit date can be changed before printing.

## 3. Scoring
- Grade: the average of the scored items on the owner's scale: **A** 4.5–5.0, **B** 3.5–4.4, **C** 2.5–3.4, **F** below 2.5. N/A items are left out.
- Each section's average, rounded (halves up), is its **1–5 grade** for the bonus program.
- **Any item scored 1** makes a follow-up for the store manager (kind *Shop evaluation*), due 7 days after the visit (`settings.evaluations.followUpDays`), with what the evaluator saw, whatever the average.
- The grade and section grades are stored with the evaluation, so the history doesn't change if the items do.

## 4. Who
- **Regional Managers** (their shops) and **Admins** print sheets, enter and see every evaluation. The evaluator (or an admin) can correct one for 7 days (`settings.evaluations.editDays`); new 1s on a correction make follow-ups too.
- **Store Managers** see their own shop's evaluations and can print them (menu: Evaluations). Covering Assistant Managers and crew don't.
- Every evaluation, correction and print is audit-logged.

## 5. Every month
- Each shop is due one evaluation per **calendar month**, by the last day.
- The regional's menu item **Shop evaluations** shows how many shops are left this month, and **Needs you** on the Overview links to it. A shop with no evaluation last month is marked **Missed last month** (from December 2026, when evaluations started in Crew). No texts: regionals are never texted.

## 6. Still to decide (owner)
1. The 1 / 3 / 5 descriptions and the six new items (energy, charts, sanitizer, labels, hand sink, fridge temperatures).
2. Whether Outside stays out of the bonus.
3. Timed-car cut-offs and points per fine.
4. Whether to require some unannounced visits (for example one a quarter).

## 7. Next: the monthly bonus score
The owner's **Shop Bonus Program** grades Labor rate (30), Linebusting (20), Health code (20), Shop culture (15) and Hustle / speed (15) from 1 to 5 every month (100 / 80 / 60 / 40 / 0% of the points), minus fines, paid quarterly. This evaluation provides the last four. Still needed: labor rate graded 1–5 from Touchpoint timecards and sales (cut-offs from the owner), a complaint log, Team A / Team B standings, and the bonus amounts.
