# Training tracker (Trainees)

*Decided by Dustin, Dec 16, 2026. Based on the shops' training packet ("Print for New TRAINING", kept by Nathan in Google Drive). Confirm with Robby.*

Crew records **where each Trainee is in training**. It never holds the training content itself: **no recipes, proportions, study material or test answers**, in the app or in this repo (the repo is public). The packet stays the source for what to teach.

## 1. The phases (from the packet)

| Phase | What happens | Ends with |
|---|---|---|
| **Phase I: training shifts** | At least **8 training shifts**: **3 Hot Bar, 3 Middle, 2 Customer service** (customer service last). Start with Hot Bar or Middle. A shift may be split over several days; extra practice shifts can go between them. | Four **tests**: Hot Bar (after the Hot Bar shifts), Middle (after the Middle shifts), Customer service (after those shifts), **Comprehensive** (after all 8). Then an **evaluation** with the trainer, a manager or the owner. Passed: they may work stations **with a trainer watching**. |
| **Phase II: speed and recall** | **2–6 weeks** of shifts with coaching. | The **critical-thinking test** (a conversation), given **4–8 shifts after Phase I**. Leadership decides whether Shadrach's is a good fit. Passed: they're a **Barista** and earn tips. Not passed: employment is reconsidered. |
| **Phase III: Barista** | Ongoing coaching and evaluations. | Crew's existing reviews, check-ins and raise checks (`docs/team-records.md`). |

## 2. What Crew keeps

A **Training** panel on a Trainee's person page (Team → a name), for store managers (their shop), regionals (their shops) and admins. Covering Assistant Managers don't record training (team pages aren't part of covering). Every entry has a date, who recorded it, the **trainer** (optional, someone at the shop) and an optional short note. Entries are audit-logged; whoever recorded the **latest** entry can remove it within 7 days (not the Phase II decision, which has already opened a follow-up); nothing is edited silently.

- **Training shifts**: Log Hot Bar 1–3, Middle 1–3, Customer service 1–2 (Customer service only after the Hot Bar and Middle shifts). A shift split over two days is logged once, when it's finished. Practice shifts aren't logged.
- **Tests**: Hot Bar, Middle, Customer service, Comprehensive, and later Critical thinking. Result **Passed** or **Retake** (every attempt is kept). Only the result; never the answers.
- **Phase I evaluation**: Passed or Not yet. Needs all 8 shifts and the 4 tests passed.
- **Phase II decision** (after the critical-thinking test is passed): **Ready for Barista** or **Not a fit** (note required).
  - Ready for Barista opens the Trainee's **raise check now** ("Passed training on …: ready for Barista?"), instead of waiting for 90 days. The store manager then **promotes them directly** (no regional approval since Dec 16, 2026; the wage rises to the Barista starting wage). The 90-day check stays as a backstop for anyone not tracked here.
  - Not a fit adds a follow-up for the store manager to talk it over with their regional. Crew doesn't deactivate anyone on its own.

The panel shows where they are and what's next, e.g. "Phase I · 5 of 8 shifts · started Dec 1 (2 weeks)" and "Next: Middle 3, then the Middle test". In Phase II it counts **shifts worked since Phase I** (from the published schedule) against the 4–8 window, and weeks against 2–6, and flags **over 6 weeks**.

## 3. On the schedule

- When adding or editing a Trainee's shift, the manager can mark it a **training shift** and pick the **trainer**. The builder shows a small "Training" tag; the trainee's My schedule says "Training with Ella" and shows the shift note (where the manager writes what to study before it, as they do today).
- A warning (never a block) if the trainer isn't scheduled for the whole training shift.
- **Auto-schedule** leaves out Trainees who have started training in Crew and haven't passed Phase I: their training shifts are planned by hand. After Phase I they're scheduled as usual (the existing Trainee rules still apply). Trainees with nothing recorded yet are scheduled as before.

## 4. Dashboard

A **Training** section in the store manager's Needs your attention lists each Trainee and their next step, flagging anyone in Phase II for over 6 weeks or 8+ shifts without the critical-thinking test.

## 5. Not in v1

- Trainers (Shift Leaders) logging shifts themselves; for now the manager logs them. Ask Robby if trainers should.
- Tips: Crew doesn't handle tips. The Phase II date is when tips start, if payroll ever needs it.
- Study material, quizzes or the packet's content inside Crew.
- Training for later roles (Animal, Shift Leader).
