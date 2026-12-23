# Crew roadmap: from the prototype to the real app

**Owner of this file:** Dustin Laster. **Product lead:** Robby Myers (kept up to date with an update per branch).
**Last updated:** December 21, 2026

This file answers three questions: **what's left, what's waiting on whom, and what's done.** Update it whenever a branch is merged or a decision is made.

---

## How we work

1. **The prototype is the idea board.** `reference/Crew Scheduler.html` is where features were tried out. It's never copied as code.
2. **Specs carry the idea into the repo.** Each feature gets a spec in `docs/` describing what it should do, with its open questions.
3. **Dustin works on a dated branch cut from the latest `main`**, named `dustin-MMDD`. Each branch builds its own **Preview** with demo data. Reload a preview's demo data at most once a day, early (one reload is about 42,000 of the 100,000 free daily D1 row writes; the limit resets at midnight UTC, 6 PM Central).
4. **When a branch is done, it becomes a pull request into `main`.** *(Dec 21, 2026)* Dustin merges it himself; Robby no longer has to approve first. Each branch gets a short update for Robby (what's new, what changes on the live site, what needs his eye), in the pull request and sent to him. Merging to `main` deploys to the live site, and the deploy applies new migrations to `crew-live`.
5. **After a merge,** tick items off below and start the next dated branch from the new `main`.

**Rules**
- Never commit real employee data, wages or Touchpoint exports. **The repo is public.**
- Decisions go in the spec (marked *decided by … on …*) and in the decisions log below, so the next session doesn't ask again.
- If a spec and CLAUDE.md disagree, CLAUDE.md wins until Robby updates it.

---

## What's left *(tidied Dec 21, 2026)*

### 1. This branch
- [x] Pushed `dustin-1221` and merged it (PR #18, Dec 21; Robby's update is the PR description) (Headquarters, Owner and his insights, Regional manager report, shop evaluations, shop bonus, weekly verse wording, HQ payroll). Migrations 0029 and 0030 applied by the deploy
- [x] Pushed `dustin-1221b` and merged it (PR #19, Dec 21; Robby's update is the PR description): the HQ guide, day notes as "What I worked on", profiles with a photo and bio, clearing People to thank. Migration 0031 applied by the deploy

- [ ] `dustin-1223` (not pushed yet): fixes from reviewing the regional and owner reports (Dec 23). Migration 0032
  - [x] Hours at another shop count there, with one overtime total; past labor uses the wage at the time
  - [x] Grades need 4 of 5 areas; changes compare like with like; nothing scored before a shop used Crew
  - [x] One way of counting turnover, new hires lost and enough days for labor %; partial weeks left out
  - [x] Headquarters people an admin picks see and print warehouse orders (Print all), so email is optional; no Role for Headquarters people
  - [x] Worst shops first; the same advice at several shops is one line; comps say "not known yet" instead of $0

### Go-live plan *(Dustin, Dec 21, 2026)*
Headquarters first, then one shop for a month, then every shop.

**Phase 1: Headquarters, Mon Jan 4 – Sun Jan 17, 2027** (exactly one pay period: staff finish their time by **Tue Jan 19, 12 PM**; Corey approves; payday **Fri Jan 22**)
- [x] HQ approver screen (Settings → Headquarters) and Corey's pay-period view (Dec 21)
- [x] Merged `dustin-1221` (PR #18, Dec 21)
- [ ] Add people on live Crew: Larry, Nathan (tick his shops), Corey and Caroline (Location → Headquarters; hourly wage if their pay should show on the payroll report), the owner if he starts now; choose Corey in Settings → Headquarters
- [ ] Decide who clocks in (hourly HQ staff; salaried admins probably not)
- [ ] Everyone signs in on their own phone and adds Crew to their home screen (a sign-in lasts 30 days)
- [x] One-page guide (`docs/guides/headquarters.md`, Dec 21): sign in, clock in and out (lunch: clock out and back in), day notes, time off, the Tuesday deadline; for Corey, approving and exporting
- [ ] Keep today's timekeeping as a backup for the two weeks; on Jan 19 Corey compares Crew's export with it (this also settles the payroll export format)
- [ ] Twilio business-texting registration (A2P 10DLC), customer profile and brand (Low-Volume Standard): can start any time. Not needed for Headquarters

**Phase 2: one shop for a month** (from about Jan 18)
- [ ] Pick the shop (Nettleton is already linked to Touchpoint sc003)
- [ ] **Text consent, before the first shop goes live** (Dustin, Dec 23, 2026). Build it by about Jan 4: the Twilio campaign can't be submitted without it and its review takes about a week
  - [ ] Crew asks each person to agree to work texts (what they're for, STOP to opt out), and records the answer and when; people who say no aren't texted
  - [ ] Public privacy policy and terms on shadrachscoffee.com that cover texting (numbers not shared for marketing, how often, message and data rates)
  - [ ] Texts start with "Crew by Shadrach's Coffee", matching the samples given to Twilio
  - [ ] Send through the registered Messaging Service (check `worker/src/lib/sms.ts`, which sends from the number only)
  - [ ] Submit the campaign and add the number to its Messaging Service
- [ ] Texting approved and `TWILIO_FROM_NUMBER` set (schedule published, time off, swaps)
- [ ] Touchpoint feed on for that shop: its Touchpoint store picked and people matched (timesheets, attendance and payroll depend on it)
- [ ] Answers: break rules for its state, under-18s, overtime, paid time off
- [ ] Role wages set; shop hours and holidays checked; shop layout set; the store manager and crew added; crew enter availability
- [ ] Robby's call on the schedule on a phone; the kiosk hidden; whether the shop uses warehouse orders
- [ ] Store manager and crew guides; When I Work kept running for at least the first two weeks
- [ ] Weekly check: schedule on time, attendance flags, timesheets against Touchpoint, payroll on Tuesday, auto-schedule tuning

**Phase 3: every shop** — fixes from the month, the walkthrough video, Nathan's shops, the rest of the team imported, When I Work switched off.

### 2. Waiting on the owner (Crew works with placeholders until then)
- [ ] Shop evaluations: approve the items, the 1/3/5 descriptions, car-time cut-offs and fine points (`shop-evaluations.md`)
- [ ] Shop bonus: labor cut-offs, points per fine, days to win back a complaint, bonus amounts per role and the winning team's extra (payout estimates show once amounts are in), the Animals' standard bonus, whether more shops join the teams (`shop-bonus.md` §4)
- [ ] Shop grades: the weights, whether store managers see their own grade, and targets (`shop-grades.md`); whether the check-in sheet may be handed to the employee
- [ ] Team insights: confirm the Ready for the next role? criteria (`team-insights.md`)
- [ ] Yearly targets: he sets them himself on Shops
- [ ] Read the 48-verse starter list (`shared/verses.ts`)
- [ ] Review the owner pages and the wording of the Owner report and owner insights (`owner.md`, `owner-reports.md`)

### 3. Waiting on Robby (answers and OKs, not code)
- [ ] Scope of the specs built since Dec 10 (store calendar is approved): schedule deadlines, promos, attendance, manager admin time (4 open questions use defaults), shop report, Touchpoint import, auto-schedule, warehouse orders, and every decision in the log marked "confirm with Robby"
- [ ] New UI patterns: collapsible side menu; Orders drop-down, delivery-day dialog and PDF pick list; drag and drop on the schedule, the templates row, Who can work this? and the Publish check list; Give away / Trade and the swap approval panel; birthday and verse looks; letter grades; the regional layout; the Reports tab bar; the owner pages
- [ ] Decide the schedule on a phone (`phone-layout.md` §2: day view recommended) and OK the phone fixes in §1
- [ ] Team records: review areas and the 1–4 scale, who sees them, and the two HR questions in `team-records.md` §3; a quick HR check that the verse with a hide switch is fine
- [ ] With Nathan: training phases match the packet; whether trainers (Shift Leaders) log training shifts themselves (`training.md`)
- [ ] The cashier totals query against the insights contract (`orders.cashier_id`, traffic rules) and whether it belongs in §4a
- [ ] What to do with the store tablet kiosk (remove it or reuse it)
- [ ] Position colors (CLAUDE.md open question 14)

### 4. Before switching off When I Work
**Answers** (CLAUDE.md open questions):
- [ ] Break rules (AR, TN, MS)
- [ ] Employees under 18 and their hour limits
- [ ] Payroll provider and export format; overtime rule confirmed
- [ ] Paid time off amounts and carryover
- [ ] Launch date / When I Work renewal date

**Setup on live Crew:**
- [ ] Notification texts (schedule published, time off, swaps, owner thank-yous) wait for A2P 10DLC registration; sign-in codes already use Twilio Verify. Update admin phone numbers
- [ ] Real team data imported from When I Work; people added top-down (admins → regionals with their shops → store managers → crew)
- [ ] Touchpoint feed turned on and checked in live Crew (each shop's Touchpoint store picked, people matched). Payroll, attendance, Store data, grades and the bonus labor rate depend on it; check the station timings against measured pace once it runs
- [ ] Admins fill in the wage for each role (Settings → Rules)
- [ ] Each store manager sets their shop layout once (Store settings → Shop layout)
- [ ] Warehouse orders: product costs and units (teas, bagels and sodas are "each" for now); verify shadrachscoffee.com with Resend, set `RESEND_API_KEY` and `EMAIL_FROM`, warehouse addresses and each shop's email on Products, and send a test order

**Still to build:**
- [ ] Printable shop check-in for regionals and admins, entered in Crew per shop (contents to be written)
- [ ] Fine-tune auto-schedule's rules and weights against real data (`auto-schedule.md`)

**Review, guides and video** *(requested by Dustin, Dec 14–15, 2026; once the features are final)*:
- [ ] Look over every report a regional sees with real-looking data: do the numbers make sense, are "all shops" and "one shop" there where useful, which need a download (CSV or PDF) or a scheduled email. Robby's OK on the changes
- [ ] How-to guides: ordering (placing, changing before the deadline, repeat last order, late orders, the note, last save wins), store manager (schedule, time off and availability, attendance, timesheets and payroll, follow-ups and raise checks), crew on a phone (sign-in, My schedule, time off, availability), regional and admin (reports, store calendar and promos, products and delivery days)
- [ ] Walkthrough video on demo data only (never real names, phone numbers or wages): ownership and regional view, a store manager's week, a crew member on a phone, Headquarters. Robby reviews it before it's shown

### Later ideas (don't build yet)
Labor budget targets with live cost while scheduling; open shifts; training for later roles (Animal, Shift Leader); owner thank-you replies coming back into Crew.

---

## Done

### On `main` (live)
- [x] Phase 1: Foundation (schema, sign-in, access levels, audit log, team)
- [x] Phase 2: Replace When I Work (schedule builder, tablet time clock *(no longer the store clock; see the Dec 9 decision below)*, timesheets, time off, employee views, texts, payroll export, When I Work import)
- [x] Phase 3: Growth (reviews, raises, follow-ups, raise & promotion approvals)
- [x] Moved to the Shadrach's Cloudflare account

### Merged to `main`
- [x] `test-dustin` (Dec 9, 2026): branch previews, weather, paid time off for Store Managers and above, Headquarters (self clock-in, day notes, time off, HQ timesheets), access changes, pay periods and the payroll deadline/report, crew see who's working, availability and preferences, the specs

### Merged to `main` from `dustin-1210` (Dec 11, 2026) and Touchpoint branches
Each item's decisions are in its spec and in the decisions log below, marked "confirm with Robby".
- [x] Store calendar: regular hours, holidays, special hours, alerts (`store-calendar.md`)
- [x] Touchpoint Timecard Audit Log import: store hours now come from Touchpoint (`touchpoint-import.md`, timecards part)
- [x] **Go-live with real people** (`go-live.md`, merged in PR #15, Dec 17, 2026): new empty `crew-live` database (demo `crew-db` kept as a backup), `npm run live:stores` and `npm run live:first-admin` (the admin types their own number in the terminal), Twilio Verify sign-in, `AUTH_MODE` twilio. People are added top-down: admins → regionals → store managers → crew. Notification texts wait for A2P 10DLC
- [x] **Automatic Touchpoint feed**, merged in PR #9 (Dec 16, 2026; hourly drink mix added Dec 17): Crew reads the shared `touchpoint` D1 database the shadrachs-insights sync fills (binding `TP_DB`, read-only) and **never calls the Touchpoint API** (Touchpoint allows one request at a time; insights is the only caller). Every hour (and **Update now**) each shop with a Touchpoint store picked brings in timecards (punches, missed clock-outs, attendance, follow-ups), net sales by hour (matches Peak's Net Sales) and the daily and hourly drink mix, for today and back 8 weeks, rewriting only days that changed. People match by remembered Touchpoint ID or name; others are matched by hand in **Automatic feed** on Store data. Migration 0022 (sets Nettleton Ave = sc003). Tested with made-up data only; still to be turned on in live Crew
- [x] Touchpoint sales, merged in PR #8 (Dec 16, 2026): Gross Revenue and All Options imports, report-type detection, several files at once, import history, editable older-menu size groups, and Station workload (per-store timing, capacity, Hot Bar / Middle heat maps, measured pace). Migration 0021. Built and tested with made-up files only. The upload page was removed Dec 17 (the feed brings everything in; the upload API is kept)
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

### Merged to `main` from `dustin-1216` (PR #12) and `dustin-1217` (PR #16, Dec 21, 2026; migrations 0027 and 0028 applied to crew-live by the deploy)
- [x] Manager dashboard (Dec 16): "Needs your attention" moved to the top, right under the deadline and payroll notices, with attendance to review in it (up to 5 rows per section, See all for the rest); the count tiles are gone; the deadline notice offers **Generate draft** when auto-schedule is on; a **My admin time** card (clocked in or not, this week's hours, last week's approval); "Today" shows today's schedule only (the kiosk's "on the clock" is hidden until Robby decides on the kiosk)
- [x] Auto-schedule and split availability (Dec 16): no shift under 3 hours and 8 hours a day at most (hard rules for auto-schedule, warnings with Schedule anyway for hand-built shifts); two shifts a day allowed; extras fitted inside availability; opening/closing spots split between two people
- [x] Building faster (Dec 16, `docs/auto-schedule.md` §6b): Who can work this? picker with Fill and Replace, check before publishing, shift templates, copy a day, drag to move or copy, lock shifts, generate one day, fairness counts (and auto-schedule spreads closes and Saturdays), changes after generating tracked, optional draft waiting before each deadline. Migration 0021
- [x] Shift swaps (Dec 16, `docs/shift-swaps.md`): give away or trade in published weeks, not within 12 hours; teammate picks up or accepts; store manager approves (Dashboard, Schedule page, menu count); both texted. No open shifts. Migration 0022
- [x] Birthdays (Dec 16): month and day on each person (Team → Edit, migration 0024), shown that day on everyone's My schedule at the shop and on the schedule builder header, and on the person page
- [x] Store-level promotions (Dec 16): store managers promote Trainee → Barista and Barista → Animal without the regional, up to the starting wage admins set (Settings → Rules)
- [x] Shop grades and employee scorecards (`docs/shop-grades.md`), built Dec 17. Waiting on the owner's answers (weights, whether managers see their grade, targets, check-in contents) and Robby's OK on letter grades
- [x] Printouts: check-in sheet per person and Store data summary (Dec 17). Owner to decide whether the check-in sheet may be handed to the employee
- [x] Shop grades: comps (unpaid orders, from the feed; migration 0028) under Cost control and short-handed rush hours (Station workload) under Reliability, both graded against the other shops (Dec 17). Need the feed running in live Crew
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
- [x] Wage by role for every role (Dec 16): admins set it in Settings → Rules; new hires and recommendations start from it
- [x] Manager report By store / By manager with Growing people and Keeping people (Dec 16)
- [x] Training tracker for Trainees (Dec 16, `docs/training.md`): Phase I shifts and tests, Phase II critical-thinking test and decision, training shifts with a trainer on the schedule, dashboard list; Ready for Barista opens the raise check (migration 0026)
- [x] Weekly Bible verse (Dec 16; daily at first, weekly the same day): one Bible verse a week for every shop at the top of My schedule, the manager dashboard and Regional overview; admins choose in Settings → Weekly verse, starter list otherwise; anyone can hide it (migration 0025)
- [x] Crew set their own birthday on Me → Availability (Dec 16, Dustin); managers can too in Team → Edit
- [x] Labor % target on sample sales (Dec 16, `auto-schedule.md` §5): reads Robby's `touchpoint_hourly_sales`; 6 weeks of made-up sample sales per shop (a "Sample sales (made up)" Gross Revenue import that real imports and the feed replace); projected sales per weekday; the labor target adds extras only while under it; busy-day Floaters; slow-day closing Middle; labor % in Draft ready and next to the shift count on the Schedule page
- [x] Merged main (Robby's Touchpoint sales, feed and Station workload) into `dustin-1216` (Dec 16). This branch's six migrations are now one, `0023_schedule_swaps_records_covers`, after Robby's 0021–0022

- [x] Manager screens checked at phone size (Dec 16, `docs/phone-layout.md`): row buttons drop below the text, descriptions wrap, tab rows scroll by themselves, Timesheets shows totals only on phones, Schedule fits nearly 3 days with names wrapping

- [x] Team records (Dec 16, `docs/team-records.md`): a person page per team member (Team → a name) with history, last 4 weeks, open follow-ups, availability and a new-hire checklist; written reviews (1–4 per area, strengths, to work on) replace Mark done; coaching notes and verbal/written warnings with an optional check-in follow-up; the regional sees the latest review on raise requests
- [x] Career ladder (Dec 16, `docs/team-records.md` §6): check-ins and raise checks by role (Baristas and Animals every 3 months, a 6-month promotion check), review written at the raise check, Baristas wait at most 60 days, Ready, waiting for a spot and the leadership bench on the Regional overview
- [x] Covering for the store manager (Dec 16, `docs/covering.md`): Store settings → Covering names an Assistant Manager for set dates; while covering they approve time off, swaps and availability, build and publish the schedule, review attendance and fix and approve timesheets, without wages, team pages or anything about themselves or the store manager. Open question 8 closed
- [x] Team insights (Dec 16, `docs/team-insights.md`): from timecards, the schedule and swaps, a **Ready for the next role?** check on the person page and in every raise check, suggested review ratings (Reliability) and tap-to-add sentences, the person's last 90 days, and up to 5 weekly **Suggestions** on the Dashboard (attendance slipping, hours, one person on a position, stalled, bench, say thanks) with Got it. Readiness criteria are Dustin's defaults in Settings; **owner to confirm**. Speed and Quality wait for Touchpoint sales. Also a **Trends** panel on each person page: 6 months of shifts, positions and on time, review averages over time, and attendance 30 days before and after each coaching note

### Merged to `main` from `dustin-1221` (PR #18, Dec 21, 2026; migrations 0029 and 0030 applied to crew-live by the deploy)
- [x] Monthly shop evaluations (Dec 21, `shop-evaluations.md`): the owner's evaluation scorecard grouped by his bonus categories, printed with Crew's details filled in, scores entered in Crew, 1s become follow-ups, one per shop each month with a count in the regional's menu and Needs you. Migration 0029. Owner to approve the items, the 1/3/5 descriptions, car-time cut-offs and fine points
- [x] Shop bonus (Dec 21, `shop-bonus.md`): the owner's monthly score (labor rate from Touchpoint or set by the regional, four categories from the evaluation, fines, complaint log), Team A/B standings and a quarter view. Migration 0030. Owner to set labor cut-offs, fine points and the bonus amounts (payouts not worked out yet)
- [x] Headquarters (Dec 21): admins, regionals and HQ staff are placed at Headquarters when added; Team → Headquarters lists everyone there
- [x] Owner (Dec 21, `owner.md`): an Owner access level (one person, set by admins, at Headquarters) with his own read-only pages: Overview, Shops and a page per shop, Leaders, person search, Shop bonus (moved from the regional's menu), evaluations, Reports and the weekly verse. No migration. Owner and Robby to review
- [x] Owner insights (Dec 21, `owner.md` §5): monthly letter, where to drop in, people to thank, who could step in, at risk of leaving, evaluator agreement, yearly targets (the owner sets them), evaluation heat map, pay cost in the letter, bonus payout estimates once amounts are set, and thank-you texts sent from Crew's number (one-way; thanked people leave the list for 30 days). Owner to review
- [x] Regional manager report (Dec 21, `owner.md` §4): Reports → Regional managers and the top of Leaders, admins and the owner only; shop grade, evaluations, raise and admin-time turnaround, late schedules and payroll, hired and left, bench, with What to do

### Merged to `main` from `dustin-1221b` (PR #19, Dec 21, 2026; migration 0031 applied to crew-live by the deploy)
- [x] HQ guide (`docs/guides/headquarters.md`) and its printable PDF (kept out of the repo)
- [x] HQ day notes are a short record of what someone worked on ("+ What I worked on"), not a note to Corey
- [x] Owner: clear someone off People to thank without thanking them (no reason asked; off for 30 days)
- [x] Profiles (Dec 21, `profiles.md`): a photo and a bio on My profile; seen by the person, their store manager, regional, admins and the owner; coworkers see photos (not bios) on the schedules; shown on the person page, Team, the leadership bench, raise approvals and raise checks, and the owner's pages. Photos kept small in D1 (`user_photos`, migration 0031), no R2 needed

---

## Decisions log

| Date | Decision | By | Where |
|---|---|---|---|
| Dec 21, 2026 | Profiles: everyone can add a photo and a bio; the leaders over them (store manager, regional, admins) see and can change them, the owner sees everyone's; coworkers at the same location see photos, not bios. HQ day notes are what someone worked on, not a note to Corey | Dustin | profiles.md, CLAUDE.md |
| Dec 21, 2026 | Corey (accountant) is the final approver for every HQ timesheet, her own included; HQ staff finish their own clock-ins and clock-outs by the payroll deadline (Tuesday 12 PM); lunch is a clock-out and a clock-in. Go-live: HQ Jan 4–17, then one shop for a month, then every shop | Dustin | CLAUDE.md, ROADMAP Go-live plan |
| Dec 21, 2026 | Dustin merges to `main` himself, without waiting for Robby's approval; Robby gets an update for each branch (what's new, live-site changes, what needs his eye) | Dustin | ROADMAP How we work |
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
