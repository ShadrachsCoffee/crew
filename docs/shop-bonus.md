# Shop bonus (the owner's Shop Bonus Program)

*Requested by Dustin, Dec 21, 2026, from the owner's **Shadrachs Shop Bonus Program** and its example score card (Southwest, Team A: 64 / 100). Built Dec 21, 2026 on `dustin-1221`. Labor cut-offs, fine points and the days to win back a complaint are placeholders for the owner; the bonus amounts aren't in Crew yet. Rules in `shared/bonus.ts`.*

## 1. The score
Every month each shop on a team is graded 1 to 5 in five categories. A 5, 4, 3, 2 or 1 earns 100 / 80 / 60 / 40 / 0% of the category's points.

| Category | Points | Graded from |
|---|---|---|
| Labor rate | 30 | The month's labor % (Touchpoint timecards × wages ÷ sales) against the shop's labor target, over or under: within 1 point is a 5, 2 a 4, 3 a 3, 4 a 2, more a 1 (`settings.bonus.laborBands`). Graded only when timecards cover the month's sales days; otherwise the regional sets the grade with a note. |
| Linebusting | 20 | The month's shop evaluation (`shop-evaluations.md`) |
| Health code | 20 | The evaluation |
| Shop culture | 15 | The evaluation |
| Hustle / speed | 15 | The evaluation |

- **Fines** come off the total, 2 points each (`settings.bonus.finePoints`): phone / distraction and dress code (seen on the evaluation, or logged by the regional between visits), and a **customer complaint not followed up and won back** within 3 days (`complaintDays`). A complaint isn't fined for happening.
- **Final score** = points earned − fines, at least 0. It's final once every category has a grade; until then it shows as "not final" (with "so far").
- Two evaluations in one month: each category is their average grade, rounded halves up.

## 2. Teams and payouts
- **Team A:** Valley View, Southwest, Caraway. **Team B:** Hilltop, Nettleton, Red Wolf (`settings.bonus.teams`; until an admin saves teams, Crew finds these shops by name). Only shops on a team are scored.
- A team's score is its shops' average. The month's winner is named once every shop on both teams has a final score. Standings reset monthly.
- **Quarter** view: each shop's three months and the quarter average, and the months each team won. Bonuses are paid quarterly; a person must be employed through the last day of the quarter, and people hired during it earn from their start month. **The dollar amounts per role and the Animals' standard bonus are still to come from the owner.** Once admins or the owner enter amounts in Change the rules → Bonus amounts (`settings.bonus.payouts`, `winnerExtraCents`), the quarter view shows a **payout estimate** per shop (people × amount × the quarter average, plus the winning team's extra per month won, new hires prorated; `payoutEstimate` in `shared/ownerInsights.ts`). Payroll applies the final rules.

## 3. Who
- **Regionals** (their shops) and **admins**: **Shop bonus** in the menu (count: open complaints). Standings, every team shop's score card, log phone and dress code fines and complaints, set a labor grade (note required), remove a fine logged by mistake (reason required; it stays on the list crossed out).
- **Store managers** (not covering Assistant Managers): their own shop's score card and the standings; log customer complaints and mark them **Won back** or **Not won back** with how it was followed up.
- **Admins** change the rules (points, grade shares, labor cut-offs, fine points, complaint days, teams) under **How the score works → Change the rules**.
- Crew don't see it in v1. Every fine, complaint, grade and rule change is audit-logged.

## 4. Still to decide (owner)
1. Labor rate cut-offs, and whether being under target should count the same as over.
2. Points per fine, and the days a shop has to win back a complaint.
3. Bonus amounts per role (managers, assistant managers, shift leads, Animals), the Animals' standard monthly bonus and how fines reduce it, and the winning team's extra.
4. Whether more shops join the teams.
