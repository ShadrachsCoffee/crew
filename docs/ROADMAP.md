# Crew roadmap: from the prototype to the real app

**Owner of this file:** Dustin Laster. **Approver:** Robby Myers.
**Last updated:** December 21, 2026

This file answers three questions: **what's done, what's waiting on Robby, and what comes next.** Update it whenever a branch is merged or a decision is made.

---

## How we work

1. **The prototype is the idea board.** `reference/Crew Scheduler.html` is where features were tried out. It's never copied as code.
2. **Specs carry the idea into the repo.** Each prototype feature gets a spec in `docs/` describing what it should do, with its open questions.
3. **Dustin works on a dated branch cut from the latest `main`**, named `dustin-MMDD` (`dustin-1210`, then `dustin-1211`). Each branch builds its own **Preview** with demo data.
4. **When a branch is done, it becomes a pull request into `main`.** Robby reviews it, answers the open questions, and merges what he approves. Merging to `main` deploys to the live site.
5. **After a merge,** apply any new migrations to the live database, tick items off below, and start the next dated branch from the new `main`.
6. The `feature/<name>` names in Step 2 are the order of work, not branch names.

**Rules**
- Never commit real employee data, wages or Touchpoint exports. **The repo is public.**
- Decisions go in the spec (marked *decided by … on …*) so the next session doesn't ask again.
- If a spec and CLAUDE.md disagree, CLAUDE.md wins until Robby updates it.

---

## Where things stand

### On `main` (live)
- [x] Phase 1: Foundation (schema, sign-in, access levels, audit log, team)
- [x] Phase 2: Replace When I Work (schedule builder, tablet time clock *(no longer the store clock; see the Dec 9 decision below)*, timesheets, time off, employee views, texts, payroll export, When I Work import)
- [x] Phase 3: Growth (reviews, raises, follow-ups, raise & promotion approvals)
- [x] Moved to the Shadrach's Cloudflare account

### Merged to `main`
- [x] `test-dustin` (Dec 9, 2026): branch previews, weather, paid time off for Store Managers and above, Headquarters (self clock-in, day notes, time off, HQ timesheets), access changes, pay periods and the payroll deadline/report, crew see who's working, availability and preferences, the specs

### Merged to `main` from `dustin-1210` (Dec 11, 2026)
Each item's decisions are in its spec and in the decisions log below, marked "confirm with Robby".
- [x] Store calendar: regular hours, holidays, special hours, alerts (`store-calendar.md`)
- [x] Touchpoint Timecard Audit Log import: store hours now come from Touchpoint (`touchpoint-import.md`, timecards part)
- [x] **Go-live with real people** (`go-live.md`, merged in PR #15, Dec 17, 2026): new empty `crew-live` database (demo `crew-db` kept as a backup), `npm run live:stores` and `npm run live:first-admin` (the admin types their own number in the terminal), Twilio Verify sign-in, `AUTH_MODE` twilio. People are added top-down: admins → regionals → store managers → crew. Notification texts wait for A2P 10DLC. No screen yet for the HQ timesheet approver
- [ ] **Automatic Touchpoint feed**, built on `touchpoint-data` (PR open, Dec 16, 2026): Crew reads the shared `touchpoint` D1 database the shadrachs-insights sync fills (binding `TP_DB`, read-only) and **never calls the Touchpoint API** (Touchpoint allows one request at a time; insights is the only caller). Every hour (and **Update now**) each shop with a Touchpoint store picked brings in timecards (punches, missed clock-outs, attendance, follow-ups), net sales by hour (matches Peak's Net Sales) and the daily and hourly drink mix (hourly added Dec 17), for today and back 8 weeks, rewriting only days that changed. People match by remembered Touchpoint ID or name; others are matched by hand in **Automatic feed** on Store data. (The Touchpoint data page and its file uploads were removed Dec 17; the upload API is kept.) Off while Crew uses demo sign-in. Migration 0022 (sets Nettleton Ave = sc003). Tested with made-up data only
- [x] Touchpoint sales, merged in PR #8 (Dec 16, 2026): Gross Revenue and All Options imports, report-type detection, several files at once, import history, editable older-menu size groups, and the **Station workload** page (per-store timing, capacity, Hot Bar / Middle heat maps, measured pace). Migration 0021. Built and tested with made-up files only: check against real exports before relying on it. Not wired into auto-schedule, report cards or the overview yet
- [x] Automatic follow-ups (Trainees every 2 weeks, Animals through Assistant Managers every 2 months, more than 3 late clock-ins in 30 days)
- [x] Raise checks: raises are based on performance; Recommend or Wait (with a note and a date)
- [x] Manager report: time as Trainee and turnover per Store Manager
- [x] Promo days (`promos.md`)
- [x] Schedule publishing deadlines (`schedule-deadlines.md`)
- [x] Shop report for regionals and admins, with revised thresholds (`shop-report.md`)
- [x] Attendance: late and no clock-in flags, the Attendance page, the attendance record (`attendance.md`)
- [x] Manager admin time with weekly regional approval and payroll (`manager-admin-time.md`)
- [x] Regional Managers are never texted
- Migrations 0005 to 0012 are on the live database. The deploy applied them a minute after the merge, so merging no longer needs a manual `db:migrate:remote`.

### Merged to `main` from `dustin-1211` (PR #5) and `dustin-1215` (PR #6), Dec 16, 2026
Migrations 0013 to 0020 go to the live database with the deploy; the order settings (warehouse addresses, Conway off) and the email secrets still need setting on live.

#### From `dustin-1211`
- [x] Schedule fits the screen: all six days without sideways scrolling on 1024 px and wider, day headers pinned while scrolling, full width with the side menu shrunk to icons, one-line deadline notices
- [x] Side menu can be collapsed or expanded on any page, remembered per device (Schedule starts collapsed). New pattern beyond the design system's fixed 17rem sidebar: **needs Robby's OK**
- [x] Shop layout (Store settings → Shop layout): each shop picks one or two drive-thru windows and hot bars (Left and Right) and which of Middle, Line Buster and Floater it uses; the schedule offers only those positions (`shop-layout.md`). Migration 0013
- [x] Auto-schedule (`auto-schedule.md`): per-store on/off and Rules on the Schedule page, **Generate this week** (fill the gaps or replace), Draft ready summary with Undo, Auto marker on shifts. Store managers can change their own store's rules. Openers start 30 min before opening and closers stay 30 min after closing (adjustable). Works from availability, time off, preferences, store hours, promos and the shop layout; skill scores, busy days and the labor target wait for Touchpoint sales. Migration 0014. Demo: on at Caraway Road

#### From `dustin-1215`
- [x] Promo acknowledgements: each promo in Promo days shows "Seen by N of M store managers" with who and when; alerts are linked to their promo (migration 0015)
- [x] Regional overview: loads every store's numbers with a few queries instead of several per store (15 stores in about 50 ms locally); shows each store's unacknowledged updates and average time to acknowledge
- [x] Store Timesheets show a manager's admin time read-only (approved, or waiting for the regional)
- [x] Auto-schedule fix: a crew longer than 8 hours (short-day shops like Downtown, 6:30a–2p plus prep) now gets a leader at 8 hours instead of none
- [x] Auto-schedule tuning: Saturday and promo days filled first; rush/midday extras retried at 4 hours; pending time off −80; 3 Saturdays in a row stays a store setting but never bends when it's on; days in a row in one position bends when no one else can take a shift (shown on the shift and in the summary)
- [x] Fixed: looking up more than 100 people at once failed (D1's 100-value limit); `usersByIds` now splits the list
- [x] Warehouse orders (`docs/orders.md`, Dustin Dec 15): Orders drop-down in the side menu (Place order, Transfer product, Products for admins); Tuesday/Friday deliveries due Monday/Thursday 12 PM; late allowed and shown on the new Order report for regionals; email waits on an address and `RESEND_API_KEY`/`EMAIL_FROM`
- [x] Orders, round 2 (Dustin, Dec 15): real product list from the order form (migration 0017); local shops only (Conway off); change a sent order until the deadline; repeat last order; several warehouse addresses; view-only admin Warehouse page with pick list; only shop managers and assistants order; regional order report with lateness detail; pick-list email
- [x] Orders, round 3 (Dustin, Dec 15): store managers choose in Team who else can order (default: assistant managers); the pick list is a printable PDF attached to every order email, with Print and Resend on the shop's orders and the Warehouse page, and a warning when an email didn't go; replies go to the shop's email; admins move, cancel or add delivery days (shops get a Got it alert, sent orders move with the day); orders are marked delivered automatically the day after delivery (migration 0019)
- [x] Transfers between shops (Dustin, Dec 15): record product given to another shop, the other shop confirms or says it doesn't match (what arrived + note), regionals and admins sort out mismatches on the Order report; menu counts for both; migration 0020. Defaults to confirm with Robby: list products only, 14 days back, no Sundays, late after 3 days
- [x] Transfer prices (Dustin, Dec 15): admins price transfers that have products without a cost (Transfer pricing, optional save to the product list); the Order report shows transfer values for all shops or one shop (gave, got, net) with a CSV download
- [ ] **Before the live run (Dustin):** enter product costs and check product units (teas, bagels and sodas are "each" for now) on Orders → Products; then cost per shop on orders
- [ ] **Before the live run:** verify shadrachscoffee.com with Resend, set `RESEND_API_KEY` and `EMAIL_FROM`, enter the warehouse addresses and each shop's email on Products, and send a test order
- [ ] Robby's OK on warehouse orders, including the new patterns: the Orders drop-down group in the side menu, the delivery-day dialog and the PDF pick list

### Specs still waiting for Robby's OK on scope
| Spec | What it is | Built? |
|---|---|---|
| `docs/store-calendar.md` | Hours, holidays, special hours, alerts | Approved Dec 10 |
| `docs/schedule-deadlines.md` | Two weeks ahead, each week due Saturday 7 PM | On `dustin-1210` |
| `docs/promos.md` | Promo days | On `dustin-1210` |
| `docs/attendance.md` | Late and no clock-ins, log or disregard | On `dustin-1210` |
| `docs/manager-admin-time.md` | Managers' time away from the shop | On `dustin-1210` (4 open questions use defaults) |
| `docs/shop-report.md` | Regional scorecard | On `dustin-1210` |
| `docs/touchpoint-import.md` | Touchpoint reports | Timecards on `dustin-1210`; sales, drink mix, bulk import and workload on `touchpoint-sales-mix` (PR) |
| `docs/auto-schedule.md` | Draft-week generator | Built on `dustin-1211` (Dustin asked Dec 11); confirm with Robby. Sales-based parts wait for Touchpoint |
| `docs/orders.md` | Warehouse orders and transfers between shops | Orders built on `dustin-1215` (Dustin, Dec 15); transfers next; confirm with Robby |

### On `dustin-1221`
- [x] Monthly shop evaluations (Dec 21, `shop-evaluations.md`): the owner's evaluation scorecard grouped by his bonus categories, printed with Crew's details filled in, scores entered in Crew, 1s become follow-ups, one per shop each month with a count in the regional's menu and Needs you. Migration 0029. Owner to approve the items, the 1/3/5 descriptions, car-time cut-offs and fine points
- [x] Shop bonus (Dec 21, `shop-bonus.md`): the owner's monthly score (labor rate from Touchpoint or set by the regional, four categories from the evaluation, fines, complaint log), Team A/B standings and a quarter view. Migration 0030. Owner to set labor cut-offs, fine points and the bonus amounts (payouts not worked out yet)
- [x] Headquarters (Dec 21): admins, regionals and HQ staff are placed at Headquarters when added; Team → Headquarters lists everyone there
- [x] Owner (Dec 21, `owner.md`): an Owner access level (one person, set by admins, at Headquarters) with his own read-only pages: Overview, Shops and a page per shop, Leaders, person search, Shop bonus (moved from the regional's menu), evaluations, Reports and the weekly verse. No migration. Owner and Robby to review
- [x] Owner insights (Dec 21, `owner.md` §5): monthly letter, where to drop in, people to thank, who could step in, at risk of leaving, evaluator agreement, yearly targets (the owner sets them), evaluation heat map, pay cost in the letter, bonus payout estimates once amounts are set. Owner to review
- [x] Regional manager report (Dec 21, `owner.md` §4): Reports → Regional managers and the top of Leaders, admins and the owner only; shop grade, evaluations, raise and admin-time turnaround, late schedules and payroll, hired and left, bench, with What to do

### Merged to `main` from `dustin-1216` (PR #12) and `dustin-1217` (PR #16, Dec 21, 2026; migrations 0027 and 0028 applied to crew-live by the deploy)
- [x] Manager dashboard (Dec 16): "Needs your attention" moved to the top, right under the deadline and payroll notices, with attendance to review in it (up to 5 rows per section, See all for the rest); the count tiles are gone; the deadline notice offers **Generate draft** when auto-schedule is on; a **My admin time** card (clocked in or not, this week's hours, last week's approval); "Today" shows today's schedule only (the kiosk's "on the clock" is hidden until Robby decides on the kiosk)

- [x] Auto-schedule and split availability (Dec 16): no shift under 3 hours and 8 hours a day at most (hard rules for auto-schedule, warnings with Schedule anyway for hand-built shifts); two shifts a day allowed; extras fitted inside availability; opening/closing spots split between two people
- [x] Building faster (Dec 16, `docs/auto-schedule.md` §6b): Who can work this? picker with Fill and Replace, check before publishing, shift templates, copy a day, drag to move or copy, lock shifts, generate one day, fairness counts (and auto-schedule spreads closes and Saturdays), changes after generating tracked, optional draft waiting before each deadline. Migration 0021
- [x] Shift swaps (Dec 16, `docs/shift-swaps.md`): give away or trade in published weeks, not within 12 hours; teammate picks up or accepts; store manager approves (Dashboard, Schedule page, menu count); both texted. No open shifts. Migration 0022
- [ ] Robby's OK on shift swaps (the Give away / Trade links on My schedule, Shifts you can pick up, the approval panel)
- [x] Birthdays (Dec 16): month and day on each person (Team → Edit, migration 0024), shown that day on everyone's My schedule at the shop and on the schedule builder header, and on the person page
- [x] Store-level promotions (Dec 16): store managers promote Trainee → Barista and Barista → Animal without the regional, up to the starting wage admins set (Settings → Rules)
- [x] Shop grades and employee scorecards (`docs/shop-grades.md`), built Dec 17. Waiting on the owner's answers (weights, whether managers see their grade, targets, check-in contents) and Robby's OK on letter grades
- [x] Printouts: check-in sheet per person and Store data summary (Dec 17). Owner to decide whether the check-in sheet may be handed to the employee
- [x] Shop grades: comps (unpaid orders, from the feed; migration 0028) under Cost control and short-handed rush hours (Station workload) under Reliability, both graded against the other shops (Dec 17). Need the feed running in live Crew
- [ ] Printable shop check-in for regionals and admins, entered in Crew per shop (contents to be written)
- [x] More report insight (Dec 17): new **Labor** tab (schedule vs actual with cost, overtime, short of the hours people asked for, pay by role vs role wages, raises and their yearly cost) and **Promos & hours** tab (promo days, holidays and special hours vs a typical day, rush window, opening and closing hours' sales vs labor); Owner report Money and people (discounts, labor off the schedule, overtime, hires vs left); Managers Follow-through; Shops no clock-ins and swaps by weekday and open/mid/close. Off-schedule cost and promo results need real Touchpoint timecards; the demo's follow the schedule exactly
- [x] Reports dates (Dec 17): any period of a year or less (presets or custom) compared with the period before, last year or custom dates, side by side; Owner report trends and recommendations use the two periods; What to do recommendations on Managers and Orders; Payroll stays by pay period
- [x] Every Reports tab has the shop picker (Dec 17): all my shops, one or a few, shared across tabs (Owner report too), named on the printout and in the print log; averages and grades still count all the viewer's shops
- [x] Every Reports tab prints (Dec 17): Print beside the tabs; printouts are always light, with a header and a Printed by / Confidential footer, no buttons, full-width tables; audit-logged
- [x] Overview store list shows projected sales, labor and labor % this week, with last week's actual labor % (Dec 17). Last week needs Touchpoint timecards; the demo has few, so it shows a dash there
- [x] Regional layout reworked (Dec 17): menu Overview, Approvals (raises + admin time), Reports, Hours & events; store picker heads the store section; Overview is Needs you plus one row per store (most to do first), 6,200 px → 1,800 px with 15 stores; grades table moved to Reports → Shops; Owner report button removed. Robby's OK on the layout
- [x] Store settings trimmed (Dec 17): regionals see Shop layout, Covering and Audit log; tablets, payroll export, team import and Rules are admin-only (server too). **How grades work** added at the bottom of Reports → Shops
- [x] Reports (Dec 17): one Reports menu item for regionals and admins with tabs (Shops, Owner report, Managers, Payroll, Orders); old links redirect. Robby's OK on the tab bar (it uses the Segmented look)
- [x] Touchpoint data page removed (Dec 17): the feed, Update now and matching people are on Store data for everyone who sees it; Station workload setup is at its bottom for regionals and admins; `/touchpoint` opens Store data
- [x] Owner report (`docs/owner-reports.md`, Dec 17): regionals and admins print or download (CSV) a report of all their shops, one shop or a few side by side: headline, shops at a glance, 13-week trends, each shop's strengths and up to 3 recommendations written from rules (not AI), and lists for upper management (money at stake, watch list, learn from, leadership bench, over capacity, weakest stretch of the week). Printing is audit-logged. Owner and Robby to review the wording of the recommendations
- [x] Store data (Dec 17): the store manager's dashboard from Touchpoint and Crew, with per-person register numbers from the orders' cashier and top people by position (`docs/store-data.md`, migration 0027)
- [x] Cleaner sales projections (Dec 17): holidays, special hours and promo days left out of the history; promo days get the shop's own promo lift (2+ past promo days, capped +60%); busy and slow judged against the shop's normal week
- [x] Skill from rush pace (Dec 17): auto-schedule's skill score is 75 ± each person's rush-hour pace at the position (capped ±20; 68 under 3 hours, 55 for Trainees)
- [x] Station caps (Dec 17): 2 per hot bar, 4 Middle, 1 per window, 1 Floater, 4 Line Busters, adjustable by admins in Settings → Rules; Station workload caps people needed and marks over-capacity hours; auto-schedule extras move or are left off. Many "+" hours in the demo suggest the default station timings are slow: check them against measured pace once the feed runs
- [x] Staff by the hour (Dec 17): auto-schedule adds Hot Bar and Middle shifts where Station workload needs more people than the plan has (rule on, up to 2 a day; confirm with Robby). Waits for the feed's drink mix in live Crew
- [x] Station workload moved (Dec 17): its grids and the auto-schedule's midday station are a section of Store data; timing, capacity, measured pace and drink mix are in Station workload setup at the bottom of Store data (regionals and admins); the menu item is gone and the old link opens Store data
- [ ] Robby: confirm the cashier totals query against the insights contract (`orders.cashier_id`, traffic rules) and whether it belongs in §4a
- [x] Wage by role for every role (Dec 16): admins set it in Settings → Rules; new hires and recommendations start from it
- [ ] Admins: fill in the real wage for each role (blank until then: promotions keep the wage, forms start empty)
- [x] Manager report By store / By manager with Growing people and Keeping people (Dec 16)
- [x] Training tracker for Trainees (Dec 16, `docs/training.md`): Phase I shifts and tests, Phase II critical-thinking test and decision, training shifts with a trainer on the schedule, dashboard list; Ready for Barista opens the raise check (migration 0026)
- [ ] Robby / Nathan: confirm the training phases match the packet; whether trainers (Shift Leaders) should log training shifts themselves
- [x] Weekly Bible verse (Dec 16; daily at first, weekly the same day): one Bible verse a week for every shop at the top of My schedule, the manager dashboard and Regional overview; admins choose in Settings → Weekly verse, starter list otherwise; anyone can hide it (migration 0025)
- [ ] Owner reads the 48-verse starter list (`shared/verses.ts`); Robby's OK on the verse look (book icon, the line on each day, the dashboard card); a quick HR check that showing it with a hide switch is fine
- [x] Crew set their own birthday on Me → Availability (Dec 16, Dustin); managers can too in Team → Edit
- [ ] Robby's OK on the birthday look (cake icon, the line on My schedule, the builder header, the Your birthday card)
- [x] Labor % target on sample sales (Dec 16, `auto-schedule.md` §5): reads Robby's `touchpoint_hourly_sales`; 6 weeks of made-up sample sales per shop (a "Sample sales (made up)" Gross Revenue import that real imports and the feed replace); projected sales per weekday; the labor target adds extras only while under it; busy-day Floaters; slow-day closing Middle; labor % in Draft ready and next to the shift count on the Schedule page
- [x] Merged main (Robby's Touchpoint sales, feed and Station workload) into `dustin-1216` (Dec 16). This branch's six migrations are now one, `0023_schedule_swaps_records_covers`, after Robby's 0021–0022
- [ ] Robby's OK on the new patterns: drag and drop on the schedule, the templates row and Who can work this? list in the shift window, the check list in the Publish window

- [x] Manager screens checked at phone size (Dec 16, `docs/phone-layout.md`): row buttons drop below the text, descriptions wrap, tab rows scroll by themselves, Timesheets shows totals only on phones, Schedule fits nearly 3 days with names wrapping
- [ ] **Robby decides the schedule on a phone** (`docs/phone-layout.md` §2): keep the week grid, add a day view on phones (recommended), or a person view; and OKs the phone fixes in §1

- [x] Team records (Dec 16, `docs/team-records.md`): a person page per team member (Team → a name) with history, last 4 weeks, open follow-ups, availability and a new-hire checklist; written reviews (1–4 per area, strengths, to work on) replace Mark done; coaching notes and verbal/written warnings with an optional check-in follow-up; the regional sees the latest review on raise requests
- [x] Career ladder (Dec 16, `docs/team-records.md` §6): check-ins and raise checks by role (Baristas and Animals every 3 months, a 6-month promotion check), review written at the raise check, Baristas wait at most 60 days, Ready, waiting for a spot and the leadership bench on the Regional overview
- [x] Covering for the store manager (Dec 16, `docs/covering.md`): Store settings → Covering names an Assistant Manager for set dates; while covering they approve time off, swaps and availability, build and publish the schedule, review attendance and fix and approve timesheets, without wages, team pages or anything about themselves or the store manager. Open question 8 closed
- [x] Team insights (Dec 16, `docs/team-insights.md`): from timecards, the schedule and swaps, a **Ready for the next role?** check on the person page and in every raise check, suggested review ratings (Reliability) and tap-to-add sentences, the person's last 90 days, and up to 5 weekly **Suggestions** on the Dashboard (attendance slipping, hours, one person on a position, stalled, bench, say thanks) with Got it. Readiness criteria are Dustin's defaults in Settings; **owner to confirm**. Speed and Quality wait for Touchpoint sales. Also a **Trends** panel on each person page: 6 months of shifts, positions and on time, review averages over time, and attendance 30 days before and after each coaching note
- [ ] Robby's OK on team records: review areas and the 1–4 scale, who sees them, and the two HR questions in `docs/team-records.md` §3 (acknowledging written warnings, how long a warning counts)

**Touchpoint sales (#7) is Robby's**, on his own branch (Dec 16).

---

## Pick up here (Dec 11, 2026)

`dustin-1210` is merged and `dustin-1211` is started (see "On `dustin-1211`" above).
- [ ] Each store manager sets their shop layout once (Store settings → Shop layout). Until they do, a shop uses the default: one Window, one Hot Bar, Middle, Line Buster and Floater.
- [ ] The `dustin-1211` preview uses the same `crew-preview-db`. Reload its demo data **once**, early in the day (one reload is about 42,000 of the 100,000 free daily D1 row writes; the limit resets at midnight UTC, 6 PM Central). See README "Previews" for pointing Wrangler at `crew-preview-db`.

**Next to build:** Touchpoint sales **(Robby is building this on his own branch, Dec 16)** (#7 below: Gross Revenue, All Options, bulk import, workload). **Needs the real Touchpoint export files from Dustin**, given directly and never committed (the repo is public). It unblocks report cards (#8), the regional overview's sales (#10), the shop report's sales trend and report card scores, and auto-schedule (#11).

**Small leftovers:**
- [x] Store Timesheets show a manager's admin time, read-only (decided Dec 15)
- [x] Promos: acknowledgement stats (Dec 15) and auto-schedule use (Dec 11)
- [x] Regional overview batched (Dec 15)
- [ ] Fine-tune the auto-schedule hard rules and weighted preferences (`auto-schedule.md`). Done Dec 15: 3 Saturdays in a row (a store setting) never bends when on; days in a row bends when no one else is free. Also done Dec 15: Saturday and promo days filled first; unfilled rush/midday extras retried at 4 hours; pending time-off penalty −35 → −80. Done Dec 16 on `dustin-1216`: split availability. Extras are fitted inside someone's block and opening/closing spots split between two people when no one can work them whole; no shift under 3 hours and 8 hours a day at most are hard rules, and two shifts in one day are allowed. Hand-built shifts get the same two checks as warnings (Schedule anyway).
- [x] Reviewed the manager dashboard (Dec 15) and made the changes on `dustin-1216` (Dec 16)

**Waiting on Robby (answers, not code):** the open questions in each spec, the admin time defaults (`manager-admin-time.md`), every decision below marked "confirm with Robby", and the Step 3 launch questions.

## Step 2: order of work

Suggested order. Each one says what it needs first.

| # | Branch | Spec | Needs first | Why this order |
|---|---|---|---|---|
| 1 | `feature/touchpoint-timecards` **(timecard import built on `dustin-1210`)** | touchpoint-import.md (Timecard Audit Log part) | — | **Store hours come from Touchpoint**, so timesheets and payroll for store staff depend on this import |
| 2 | `feature/store-calendar` | store-calendar.md | — | Hours, holidays and alerts are used by almost everything else |
| 3 | `feature/admin-time` **(built on `dustin-1210`; open questions use defaults)** | manager-admin-time.md | 1 | Managers' Crew clock-in for admin work; checks for overlap with Touchpoint hours |
| 4 | `feature/schedule-deadlines` **(built on `dustin-1210`; full regional numbers wait for the shop report)** | schedule-deadlines.md | — | Small; enforces the company standard from day one |
| 5 | `feature/promos` **(built on `dustin-1210`; acknowledgement stats and auto-schedule use still to build)** | promos.md | 2 | Reuses the alert system from #2 |
| 6 | `feature/attendance` **(built on `dustin-1210`)** | attendance.md | 1 | Checks Touchpoint clock-ins against the published schedule |
| 7 | `feature/touchpoint-sales` **(built on `touchpoint-sales-mix`, PR open)** | touchpoint-import.md (Gross Revenue, All Options, bulk import, workload) | 1 | Starts Phase 4: sales and drink-mix history |
| 8 | `feature/report-cards` | CLAUDE.md feature 8 | 7 | Grades by position, heat map, best crew |
| 9 | `feature/shop-report` **(built on `dustin-1210`; sales trend and report card scores show "No data" until their sources exist)** | shop-report.md | 1, 2, 4, 6 (7 for trends) | Pulls the numbers from all of the above |
| 10 | `feature/regional-overview` | CLAUDE.md feature 9 | 7 | Sales and labor per store |
| 11 | `feature/auto-schedule` | auto-schedule.md | 2, 5, 7, 8 + Robby's OK | Needs hours, promos, sales and skill scores to work well |
| 12 | `feature/orders` | orders.md | Robby's OK, product list, order email address | Store managers and assistant managers send warehouse orders by email and record product transfers between shops (the receiving manager confirms); costs added later |

Items 1, 2 and 4 don't depend on each other and could be built in parallel by different people.

## Step 3: ready to switch off When I Work

These are CLAUDE.md open questions that block launch, not features:
- [ ] Break rules (AR, TN, MS)
- [ ] Employees under 18 and their hour limits
- [ ] Payroll provider and export format
- [x] Shift limits around opening hours: 60 minutes each side (decided Dec 10)
- [ ] Position colors approved
- [ ] Real Twilio texts switched on (`AUTH_MODE = "twilio"`), and admin phone numbers updated
- [ ] Real team data imported from When I Work
- [ ] Touchpoint timecard import running on a regular schedule (who imports, how often) so payroll has every day
- [ ] Robby decides what to do with the store tablet kiosk (remove it or reuse it)
- [ ] Launch date / When I Work renewal date

### Before launch: how-to guides *(requested by Dustin, Dec 15, 2026)*
Short guides people can keep, starting with ordering. Write them once the features are final.
- [ ] Ordering from the warehouse (store managers and whoever they turn on): placing, changing before the deadline, repeat last order, late orders, what goes in the note, and that two people editing the same draft at once means the last save wins
- [ ] Store manager guides: schedule and publishing, time off and availability, attendance, timesheets and payroll, follow-ups and raise checks
- [ ] Crew guide (phone): signing in, My schedule, time off, availability
- [ ] Regional and admin guides: reports, store calendar and promos, products and delivery days

### Before launch: review the regional reports and export options *(requested by Dustin, Dec 15, 2026)*
Once the features are final, go through every report a Regional Manager sees, with real-looking data, and decide what needs changing and what should be exportable.
- [ ] Look over each report: regional overview, shop report, manager report, payroll report, order report (warehouse orders and transfers between shops, all shops and one shop), raise approvals
- [ ] Check the numbers make sense to a regional, and that "all shops" and "one shop" views exist where they're useful
- [ ] Exporting options: today the payroll report and transfers download CSV. Decide which other reports need a download, and in what form (CSV for spreadsheets, PDF to print or send), and whether any should be emailed on a schedule
- [ ] Robby's OK on the changes

### Last step before launch: walkthrough video *(requested by Dustin, Dec 14, 2026)*
Once the features are final, make a video that simulates a real week in Crew and walks through using it, to present to ownership and the store managers.
- [ ] Record it on the demo data (a preview or local copy), never real employee names, phone numbers or wages
- [ ] Ownership and regional view: regional overview, shop report, manager report, payroll report, raise approvals, store calendar and promos
- [ ] Store manager's week: shop layout, building the schedule (auto-schedule, then edits), publishing before the deadline, time off and availability requests, attendance, timesheets and the payroll deadline, follow-ups and raise checks, admin time
- [ ] Crew member on a phone: signing in with a text code, My schedule, requesting time off, availability and preferences
- [ ] Headquarters: clock in and out, time off, Corey approving HQ timesheets
- [ ] Robby reviews it before it's shown

---

## Decisions log

| Date | Decision | By | Where |
|---|---|---|---|
| Dec 21, 2026 | Weekly verse names no translation (the King James Version label removed); other translations may be used | Dustin | CLAUDE.md feature 3 |
| Dec 17, 2026 | Regional layout: Approvals combines raises and admin time; Hours & events moves to the regional's section; the store picker heads the store section; the Overview is Needs you plus a one-row-per-store list | Dustin | CLAUDE.md feature 9 |
| Dec 17, 2026 | Store settings for regionals: only Shop layout, Covering and Audit log; tablets, shop payroll export, team import and Rules are admin-only. Regionals read How grades work on Reports → Shops | Dustin | CLAUDE.md Who uses it |
| Dec 17, 2026 | Reports gathered under one menu item with tabs; the Touchpoint data page (file uploads) removed now that the feed brings everything in | Dustin | CLAUDE.md features 8 and 9 |
| Dec 17, 2026 | Owner report for regionals and admins: all shops or a selection, trends, rule-based recommendations with their numbers, upper-management lists; no wages per person, no review or coaching text, names only on the leadership bench | Dustin | docs/owner-reports.md |
| Dec 17, 2026 | Shops get A–F grades (People 30, Sales 20, Cost 20, Reliability 15, Follow-through 15; admins can change); no warehouse-ordering measure; people get scorecards, not grades; a printed shop check-in will be entered per shop | Dustin | docs/shop-grades.md |
| Dec 17, 2026 | Store managers' Touchpoint data becomes Store data, a shop dashboard; per-person register numbers from each order's cashier; top people by position shown with their numbers, never as a grade | Dustin | CLAUDE.md feature 8, docs/store-data.md |
| Dec 16, 2026 | Trainee → Barista and Barista → Animal need no regional approval; the wage moves up to a starting wage per role set by admins; more than that is a recommendation. Regionals compare stores on growth and turnover instead | Dustin | CLAUDE.md feature 6, 9 |
| Dec 16, 2026 | Training tracker from the training packet: 8 shifts + 4 tests + evaluation, then the critical-thinking test 4–8 shifts later; Ready for Barista opens the raise check; no recipes or test answers in Crew | Dustin | docs/training.md |
| Dec 16, 2026 | Bible verse weekly instead of daily (one per Mon–Sat week, top of My schedule and dashboards) | Dustin | CLAUDE.md feature 3 |
| Dec 16, 2026 | Verse of the day: KJV, one per day, same for every shop, no devotionals, chosen by admins, on My schedule and manager and regional dashboards; anyone can hide it | Dustin | CLAUDE.md feature 3 |
| Dec 16, 2026 | Birthdays on the schedule: month and day only (no year), set by each person (optional) or their manager, shown to the whole shop that day | Dustin | CLAUDE.md feature 3 |
| Dec 16, 2026 | Build the labor % target now on made-up sample sales; real Touchpoint sales replace them when imported | Dustin | auto-schedule.md §5 |
| Dec 9, 2026 | Auto-schedule never schedules outside someone's availability | Dustin | auto-schedule.md |
| Dec 9, 2026 | Hand-built shifts outside availability stay a warning, not a block | Dustin | auto-schedule.md, CLAUDE.md feature 3 |
| Dec 9, 2026 | Store crew and managers clock in on **Touchpoint** in the shop; HQ always uses **Crew's** clock-in; managers use Crew's clock-in for admin work outside the shop. The store tablet kiosk is not the store time clock | Dustin (confirm with Robby) | CLAUDE.md feature 2, attendance.md, touchpoint-import.md, manager-admin-time.md, shop-report.md |
| Dec 10, 2026 | Store calendar: 60-min shift limits around store hours (warning past that); closures and special hours text store managers; holidays can be set for all stores at once; shifts on closed days are flagged, not removed | Dustin | store-calendar.md, CLAUDE.md feature 3 |
| Dec 10, 2026 | Automatic follow-ups: new hires at 2 weeks and 1 month; Animals, Shift Leaders and Assistant Managers every 2 months; anyone with more than 3 late clock-ins (over 5 min) in 30 days, counted from the Touchpoint timecard import | Dustin | CLAUDE.md feature 5, attendance.md |
| Dec 10, 2026 | Trainees get a follow-up every 2 weeks while they're a Trainee (replaces the new-hire 2-week and 1-month ones for Trainees) | Dustin | CLAUDE.md feature 5 |
| Dec 10, 2026 | Manager report for regionals and admins: time as Trainee and turnover per Store Manager; deactivating someone now asks for their last day and why they left | Dustin | CLAUDE.md feature 9 |
| Dec 10, 2026 | Removed the 2-week and 1-month new-hire follow-ups; the Trainee 2-week check-in covers new people | Dustin | CLAUDE.md feature 5 |
| Dec 10, 2026 | Shop report: Regional Managers and Admins only (store managers don't see their own); Copy summary, no automatic weekly send; its own page under My stores; thresholds in `settings.shopReport` | Dustin | shop-report.md, CLAUDE.md feature 9 |
| Dec 10, 2026 | Shop report thresholds revised: rates per team member or punch, response times rated from 3 items, raises overdue only 30 days after eligible with no decision, holiday/closure/promo weeks skipped, sales vs the 4-week average, build time shown but not rated, stores New for their first 4 weeks | Dustin | shop-report.md |
| Dec 10, 2026 | Raises are based on performance, not time: "raise-eligible" replaced by Raise check follow-ups (recommend, or Wait with a note and a date that creates the next one; denial creates one 60 days out; store managers' go to the regional; nearby check-ins folded in; 3+ Waits in a row on the shop report). Migration 0010 | Dustin | CLAUDE.md feature 5, shop-report.md |
| Dec 10, 2026 | Regional Managers never get texts. Everything for them is in Crew (nav counts, Regional page, reports). Removed: late-payroll text, new raise request text, admin-time reminder | Dustin | CLAUDE.md features 10, 11 |
| Dec 10, 2026 | Attendance: 5-minute grace, no text for a no clock-in, crew don't see their record in v1, records kept for good (90 days shown), early clock-outs and break returns not flagged yet. Attendance page built; migration 0011 | Dustin | attendance.md, CLAUDE.md feature 2 |
| Dec 10, 2026 | Schedule deadlines: every store publishes each week by Saturday 7 PM, 9 days before it starts; a late week is logged and reported, with no text to the regional (the store manager still gets a reminder 24 hours before); publishing is never blocked | Dustin | schedule-deadlines.md, CLAUDE.md feature 3 |
| Dec 10, 2026 | Promo days: admins can pick any stores; promos can be edited (managers get an "updated" alert); optional rush window and extra-staff fields; no texts to crew; past and removed promos are kept | Dustin | promos.md, CLAUDE.md feature 12 |
| Dec 11, 2026 | Shop layout: each shop sets one or two drive-thru windows and hot bars (Left and Right, set separately) and which of Middle, Line Buster and Floater it uses; store managers, regionals and admins can change it; the schedule offers only those positions; Left and Right share their base color and preferences; existing shifts keep old positions until edited | Dustin | shop-layout.md, CLAUDE.md feature 3 |
| Dec 11, 2026 | Build auto-schedule now (moved up from Later ideas). Store managers can change their own store's auto-schedule rules (regionals and admins too); openers start 30 min before opening and closers stay 30 min after closing, adjustable per store; no texts and nothing published by it | Dustin (confirm with Robby) | auto-schedule.md, CLAUDE.md |
| Dec 15, 2026 | Proposed: internal warehouse orders (emailed to the warehouse, built and delivered from there) and product transfers between shops, confirmed by the receiving manager; managers and assistant managers; costs added later | Dustin (confirm with Robby) | orders.md, ROADMAP #12 |
| Dec 15, 2026 | Transfers without a price: the admin prices them and pushes them through; regionals don't price, they see transfer values for all shops and each shop in the Order report (with a download) | Dustin | orders.md §3 |
| Dec 15, 2026 | Transfers between shops built: same people as ordering; products from the list only (odd items in the note); a mismatch goes to the regional to sort out; no texts | Dustin (defaults confirm with Robby) | orders.md §3 |
| Dec 15, 2026 | Orders: the store manager turns ordering on or off per person in Team (assistant managers on by default); the pick list is a printable PDF attached to the order email (dustin@ and order@); admins can move delivery days and shops get an alert; orders are marked delivered automatically; replies go to the shop; admins don't change shops' orders, only the product list; guides before launch, starting with ordering | Dustin | orders.md, ROADMAP |
| Dec 15, 2026 | Auto-schedule tuning: fill Saturdays and promo days first; retry rush/midday extras at 4 hours; requested-but-undecided day off penalty −80 | Dustin | auto-schedule.md |
| Dec 15, 2026 | Auto-schedule: "no 3 Saturdays in a row" stays a store checkbox, and when on it never bends; "days in a row in one position" bends when no one else can take the shift. The draft stays fully editable by the manager before publishing | Dustin | auto-schedule.md |
| Dec 15, 2026 | Store Timesheets show a manager's admin time read-only (approved or waiting); approval stays on the Admin time page and payroll adds approved minutes | Dustin | manager-admin-time.md |
| Dec 16, 2026 | Assistant Managers cover for the store manager only for named dates (approvals, schedule, attendance, timesheets); Shift Leaders stay Crew. 31 days max, the store manager, regional or admin names them, more than one can cover at once, a covering AM sees swap reasons | Dustin | covering.md |
| Dec 16, 2026 | Team insights: readiness criteria per role (positions, on time, missed clock-ins, latest review, opens/closes, shifts in 90 days), suggested review ratings and weekly Dashboard suggestions; suggestions only, always with their numbers, never seen by employees | Dustin (owner to confirm the criteria) | team-insights.md |
| Dec 16, 2026 | Manager dashboard: Needs your attention first (with attendance), no count tiles, Generate draft on the deadline notice, the manager's own admin time; kiosk "on the clock" hidden. Robby builds Touchpoint sales | Dustin | ROADMAP |
| Dec 16, 2026 | Auto-schedule: no shift under 3 hours and 8 hours a day at most are hard rules (not store settings); two shifts in one day are fine within the 8 hours; extras fit inside split availability and opening/closing spots can be split between two people | Dustin | auto-schedule.md |
| Dec 16, 2026 | Phone fixes to manager screens made; how the schedule looks on a phone left to Robby | Dustin (Robby decides) | phone-layout.md |
| Dec 16, 2026 | Regional Managers promote and change pay without an Admin's approval; Admins can also change roles (open question 7 closed) | Dustin | CLAUDE.md |
| Dec 16, 2026 | Career ladder: Barista and Animal 3-month check-ins and 6-month promotion checks, review at the check, Barista Wait max 60 days, leadership bench; Waits flagged only for Trainees and Baristas | Dustin | team-records.md §6 |
| Dec 16, 2026 | Written reviews replace Mark done; coaching notes and warnings; one page per person; new-hire checklist. Employees don't see them | Dustin (Robby to confirm) | team-records.md |
| Dec 16, 2026 | Shift swaps now (give away and trade, manager approves, 12-hour cutoff, leader spots to Shift Leaders and above, texts on the decision); no open shifts for now | Dustin | shift-swaps.md |
| Dec 16, 2026 | Hand-built shifts under 3 hours or over 8 hours a day are warnings the manager can schedule past | Dustin | CLAUDE.md feature 3 |
| Dec 16, 2026 | Schedule helpers: Who can work this?, check before publishing, templates, copy day, drag, lock, one-day generate, fairness, edit tracking, draft waiting (store setting, off by default) | Dustin (new patterns need Robby's OK) | auto-schedule.md §6b |
| Dec 14, 2026 | Before launch, make a walkthrough video on demo data that simulates using Crew, for ownership and store managers | Dustin | ROADMAP Step 3 |
| Dec 11, 2026 | Store settings: store managers see only Shop layout. Time clock tablets, payroll export, import, rules and the audit log are for Regional Managers and Admins (checked on the server too); store managers keep timesheets. HQ's payroll export is unchanged (admins and the HQ approver) | Dustin | ROADMAP |
