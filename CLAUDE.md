# Crew

Crew is Shadrach's Coffee's internal app for scheduling, time clock, time off, and employee growth (reviews, raises, report cards). It replaces When I Work across all 15 stores and adds features When I Work doesn't have.

This is a **fresh build**. An earlier HTML prototype existed (see `STATUS.md` for its feature list). Use `STATUS.md` and the prototype in `reference/` as descriptions of *what the product should do*, not as code to copy. Where this file and `STATUS.md` disagree, this file wins.

- **Owner / product lead:** Robby Myers (designer, also an Admin user)
- **URL:** `crew.shadrachscoffee.com`
- **Design:** follow `documents/DESIGN-SYSTEM.md` for every visual decision (colors, type, spacing, components). Don't invent styles that aren't in it; if something is missing, ask.
- **Logos:** `img/` (`CircleS-LightMode.svg`, `CircleS-DarkMode.svg`, `FuelSoul.svg`)
- **Stores:** `docs/stores.md` (seed data for all 15 locations)
- **Roadmap:** `docs/ROADMAP.md` (what's done, what's waiting on Robby, which feature branch comes next). Read it at the start of a session; update it when a branch is merged or a decision is made.
- **Feature specs (proposed, pending Robby's OK):** `docs/shift-swaps.md`, `docs/store-calendar.md`, `docs/schedule-deadlines.md`, `docs/promos.md`, `docs/attendance.md`, `docs/manager-admin-time.md`, `docs/touchpoint-import.md`, `docs/shop-report.md`, `docs/auto-schedule.md`, `docs/shop-layout.md`, `docs/orders.md`, `docs/phone-layout.md`, `docs/team-records.md`, `docs/team-insights.md`, `docs/covering.md`, `docs/training.md`, `docs/store-data.md`, `docs/shop-grades.md`, `docs/shop-evaluations.md`, `docs/shop-bonus.md`, `docs/owner.md`, `docs/profiles.md`. Read the matching spec before building in that area. Where a spec and this file disagree, this file wins.
- **Prototype:** `reference/Crew Scheduler.html` is the earlier single-file prototype (sample data, saves only to the browser). Open it to see how screens and flows were meant to work: schedule builder, hybrid shifts, time-off approval, raise approvals, report cards. Use it for **behavior and layout ideas only**. Don't copy its code, data structures, or styling; the design system replaces its look, and it has no time clock.

---

## Tech stack

Everything runs on **Cloudflare**.

- **App:** one Cloudflare Worker serving the API and the frontend (Workers static assets)
- **API:** TypeScript + Hono
- **Database:** Cloudflare D1 (SQLite) with Drizzle ORM; schema changes only through migrations
- **Frontend:** React + Vite + TypeScript + Tailwind CSS 4 (as the design system assumes), mobile-first; must also work on a store tablet and a manager's laptop
- **Sign-in:** phone number + one-time text code (Twilio Verify or similar). Sessions in a secure, HTTP-only cookie.
- **Files (CSV uploads/exports):** R2 if storage is needed
- **Tests:** Vitest; test business rules (scheduling limits, punch math, permissions) thoroughly
- **Local dev:** `wrangler dev` with a local D1 database and seed data

Version 1 is a **web app**. No native app.

If a choice here turns out to be a poor fit, explain why and propose an alternative before switching.

### Conventions
- Never edit a migration that has already been applied; add a new one.
- Store all timestamps in UTC; show them in the store's time zone. All stores are currently `America/Chicago`, but keep `timezone` as a column on `stores`.
- Money is stored as integer cents. Hours are stored as minutes.
- Every change to wages, roles, punches, approvals, or permissions writes an **audit log** row (who, what, before, after, when).
- Check permissions on the server for every request. Hiding a button is not security.
- Never put secrets (Twilio keys, etc.) in the repo. Use Wrangler secrets.

---

## Who uses it

### Access levels
| Access | Who | Sees |
|---|---|---|
| **Owner** | One person, set by an admin | Every shop, person and report, read-only; no schedules, time off, timesheets or orders (`docs/owner.md`) |
| **Admin** | Robby Myers, Dustin Laster, Larry Billing | Everything, all stores, including HQ timesheets |
| **Regional Manager** | Nathan Maddox (all stores, for now) | Only their assigned stores |
| **Store Manager** | The person with the Manager role at a store | Only their store |
| **Crew** | Everyone else | Their own schedule, time off, and punches |

**Store settings** *(decided by Dustin, Dec 17, 2026)*: store managers and regionals see **Shop layout** and **Covering**; regionals also the **Audit log** for their shops. Time clock tablets, payroll export (for shops), team import and Rules are **admin-only**, on the server too: admins set them up and change them, and they only confused regionals. HQ's own payroll export is unchanged.

**Covering for the store manager** *(decided by Dustin, Dec 16, 2026; `docs/covering.md`)*: when the store manager is away, they (or the regional or an admin) name an **Assistant Manager to cover** for set dates (Store settings → Covering, at most 31 days, ends on its own; the Assistant Manager is texted; audit-logged). While covering, the Assistant Manager does the day-to-day work at that store: approve time off, swaps and availability changes, build and publish the schedule (auto-schedule too, not its rules), review attendance, fix punches and approve timesheets. Never wages, team pages, reviews, follow-ups, raises or store settings, and nothing about themselves or the store manager. Shift Leaders stay at Crew access (plus ordering if turned on). Server check: `requireStoreWork()` (`canWorkStore` in `shared/rules.ts`); everything else keeps `requireManager()`.

**Headquarters** is a location (`stores.kind = 'hq'`, Jonesboro, AR), not a store: no schedule, no regional, no tablet. The admins, Nathan, Corey Smith and Caroline Hockle work there. *(Dec 21, 2026, Dustin)*: admins (including the owner), regional managers and HQ staff are assigned to Headquarters when added. Admins and regionals always go there (also when an admin changes someone's access to one of those); admins pick **Location → Headquarters** for HQ staff (Crew access, no shop role: the add and edit forms don't show Role for Headquarters; optional hourly wage). Only admins add or move people there, and it never has a store manager. Team → **Headquarters** lists everyone there. HQ staff who aren't admins (Corey, Caroline) see only **My week** (clock in/out, a short note each day on what they worked on) and **Time off** (recorded, auto-approved, paid or unpaid). Corey, the accountant, also approves HQ timesheets (`settings.hq.timesheetApproverId`, chosen by admins in Settings → Headquarters). *(Dec 21, 2026, Dustin)*: HQ staff finish their own clock-ins and clock-outs by the payroll deadline (Tuesday 12 PM); **lunch is a clock-out and a clock-in**. Corey is the **final approver** for every HQ timesheet, her own included; admins can look but not approve. HQ timesheets open on the pay period (both weeks per person, overtime, who still has a missing clock-out, Approve pay period, Export pay period) and show time out between clock-outs and clock-ins.

**Owner** *(requested by Dustin, Dec 21, 2026; `docs/owner.md`)*: one person, set by an admin and placed at Headquarters; never texted. His own menu: **Overview** (tiles, Worth a look from rules, bonus standings, shops), **Shops** (each opens a shop page: grade and why, evaluations, people, Store data), **Leaders** (the Regional manager report, the Manager report, the leadership bench), **Shop bonus**, **Shop evaluations**, **Reports** (not Payroll or Orders), **Weekly verse**, and **Find a person** (read-only person pages with wages and coaching notes). Also **Monthly letter** and, on his pages, where to drop in, people to thank, who could step in, at risk of leaving, evaluator agreement, yearly targets and an evaluation heat map (§5 of the spec; `shared/ownerInsights.ts`). He does shop evaluations, changes the bonus rules, sets yearly targets and chooses the weekly verse; nothing else. The server checks him as an admin and `worker/src/lib/owner.ts` keeps him read-only and off schedules, time off, timesheets, attendance, payroll and orders.

### Employee roles (job titles)
In order of seniority:
1. **Trainee**
2. **Barista**
3. **Animal**: a barista in transition to Shift Leader, showing leadership and enthusiasm
4. **Shift Leader**
5. **Assistant Manager**
6. **Manager**

Role (job title) and access level are separate fields. For example, an Admin may not have a store role.

### Positions (what someone works during a shift)
**Window, Hot Bar, Middle, Line Buster, Floater.** Each has its own color from the design system.

**Shop layout** *(decided by Dustin, Dec 11, 2026; `docs/shop-layout.md`)*: shops differ. Some have one drive-thru lane (one Window, one Hot Bar); others have two, called **Left and Right** (Left Window, Right Hot Bar, …), and windows and hot bars are set separately. Each shop also picks which of Middle, Line Buster and Floater it uses. Store managers set it in Store settings → Shop layout (regionals and admins can too); the schedule offers only that shop's positions. Left/Right share their base position's color and preferences. Code: `shared/shopLayout.ts`, `stores.layout`.

**How the positions work and how many fit** *(Dustin, Dec 17, 2026)*: **Window** greets cars as they pull up, keeps drinks in order, passes them out and restocks. **Line Busters** go out to the cars to take orders and cash (sometimes leaving cash to Window); some shifts skip the Line Buster and Window takes orders too. **Hot Bar** and **Middle** make the drinks. Most people at once: **2 per hot bar, 4 at Middle, 1 per window, 1 Floater, 4 Line Busters** (`settings.stationCaps`, `stationCaps` in `shared/shopLayout.ts`); **admins can change them** in Settings → Rules → Most people at each position (1 to 10, audit-logged). Station workload never asks for more than that and marks the hour **over capacity**; auto-schedule moves or leaves off an extra person who'd go over.

---

## Features

### 1. Sign-in
- Phone number → text code → signed in.
- Only phone numbers already added by a manager or admin can sign in. No self-signup.

### 2. Time clock

**Where hours come from** *(decided by Dustin, Dec 9, 2026; confirm with Robby)*

| Who | In-shop hours | Work outside the shop |
|---|---|---|
| **Store crew** (Trainee through Assistant Manager) | **Touchpoint** (they keep clocking in on the POS) | n/a |
| **Store Managers** | **Touchpoint** | **Crew clock-in** (admin time, see `docs/manager-admin-time.md`) |
| **Headquarters staff** | n/a | **Crew clock-in** (always) |

- Touchpoint stays the time clock in the shops. Store hours reach Crew through the **Touchpoint Timecard Audit Log import** (`docs/touchpoint-import.md`), and that import feeds timesheets, attendance and payroll for store staff.
- **Working at another shop** *(Dec 23, 2026)*: hours count at the shop where they were worked (timesheet, payroll, labor); a manager confirms who it is in Store data's matching list; overtime adds up all shops. Labor cost uses the wage on the day (`docs/touchpoint-import.md`).
- Crew's own clock-in is for HQ staff and for managers' admin time only. Both use the self clock-in on their own device (the pattern already built for HQ).
- A manager's in-shop (Touchpoint) and admin (Crew) time must not overlap. Flag any overlap for review.
- **Manager admin time** (`docs/manager-admin-time.md`, built Dec 10, 2026): store managers clock in from their own device for work away from the shop (required note); entries overlapping Touchpoint in-shop time are flagged; the Regional Manager approves each Mon–Sun week; approved time is added to the manager's payroll hours. Changing an approved week sends it back. Open questions (who else logs it, overtime, rate, deadline) have defaults in `settings.adminTime`; confirm with Robby.
- **Attendance** *(decided by Dustin, Dec 10, 2026; `docs/attendance.md`)*: after each Touchpoint timecard import, published shifts are checked for **late** clock-ins (more than 5 minutes) and **no clock-ins** (only on days with timecards; never closed days or approved time off). Store managers review them on the **Attendance** page: **Log** to the employee's attendance record (kept for good, shown 90 days, plus manual notes) or **Disregard** with a reason and explanation; Undo is allowed. No texts. Crew don't see attendance in v1. A store manager's own flags go to their regional.
- **The store tablet kiosk below is already built but is not the store time clock.** Don't build more on it. Robby decides whether to remove it or keep it for something else.

The original tablet design, kept for reference:
- One shared tablet per store, running Crew in a locked "kiosk" view.
- An admin registers a tablet to a store once (Settings → Time clock tablets; admin-only since Dec 17, 2026). After that it shows only the clock-in screen for that store.
- Employees enter a **personal PIN** to: clock in, start break, end break, clock out.
- The screen confirms who punched and what action they took (e.g., "Clocked in, Jordan, 5:58 AM").
- PINs must be unique within a store. Managers can reset an employee's PIN.
- **Breaks** are tracked as punches and can be **paid or unpaid** (rules TBD, see Open questions).
- Missed punches (forgot to clock out, etc.) show up for the manager to fix. Every edit needs a reason and is audit-logged.
- Timesheets: per person, per week, with scheduled vs. actual hours.

### 3. Scheduling
- **Monday–Saturday only.** All stores are closed Sundays. Sundays don't appear anywhere.
- Build up to **13 weeks ahead**.
- Every shift has a position. **Hybrid shifts** split one shift across several positions in sequence (e.g., 3 hrs Window, then 5 hrs Hot Bar).
- Weeks are **draft** or **published**. Show "edited since publishing" after changes.
- **Publishing deadline** *(decided by Dustin, Dec 10, 2026)*: two weeks are always published ahead; each week is due **Saturday 7 PM, 9 days before it starts** (settings `scheduling.publishDaysBefore` / `publishDeadlineMinutes`). Store managers see overdue / next-due banners and get a text 24 hours before. A missed deadline is logged as late (audit log + `schedule_notices`) and shows on the regional overview; no text to the regional. Publishing is never blocked; on time is judged by the first publish. See `docs/schedule-deadlines.md`.
- Copy last week; clear a week; filter by role.
- Daily coverage count per position; flag positions with nobody on them.
- Weekly hours per person; warn over 40 hours.
- Hard rules: no overlapping shifts, no shifts on approved time off, 12-hour max per shift.
- **Short shifts and long days** *(decided by Dustin, Dec 16, 2026)*: a shift under 3 hours, or someone working more than 8 hours in a day (two shifts in a day are fine), is a **warning** on hand-built shifts: the manager can press Schedule anyway. Auto-schedule never breaks either (`shared/rules.ts`).
- Shifts may start up to 60 min before opening and end up to 60 min after closing (prep and cleanup); further is a warning. No shifts on closed days.
- **Store calendar** (`docs/store-calendar.md`): Regional Managers and Admins set regular hours per weekday, holidays and special hours for their stores; store managers get alerts (Got it) and a text for closures and special hours.

- **Availability** (Me → Availability): each person's weekly Mon–Sat availability (a day can be split into up to 3 blocks, e.g. 5:30a–10a and 1p–10p for students), max hours per day, and hours wanted per week. Set once directly; later changes are requests the store manager approves or denies (deny needs a note). Scheduling outside availability is a soft warning, not a block.
- **Building faster** *(requested by Dustin, Dec 16, 2026; see `docs/auto-schedule.md` §6b)*: Who can work this? (ranked picker, Fill on unfilled spots, Replace), a check before publishing (reminders, never a block), shift templates per shop, copy a day, drag to move (Option to copy), lock shifts, generate one day, fairness counts (closes and Saturdays over 4 weeks), and an optional draft waiting before each deadline.
- **Birthdays** *(requested by Dustin, Dec 16, 2026)*: a kind touch so a shop can celebrate together. Each person can set their own on **Me → Availability** (optional; blank means it isn't shown), and managers (and regionals, admins) can set it in Team → Edit. **Month and day only, no year.** Changes are audit-logged. On that day it shows on everyone's **My schedule** at that shop, working or not ("Happy birthday from your crew!" for the person), and on the schedule builder's day header. A Sunday birthday shows on Saturday; Feb 29 is Feb 28 in other years; people who've left aren't shown. Rules in `shared/birthdays.ts`.
- **Weekly Bible verse** *(decided by Dustin, Dec 16, 2026; changed from daily to weekly the same day)*: we're a Christian company, so each Mon–Sat week shows one Bible verse, **the same for every shop** *(Dec 21, 2026: no translation is named; verses chosen may come from any translation)*. No devotionals. It shows at the top of everyone's **My schedule** for that week and of the **manager dashboard** and **Regional overview**. Admins (the owner and Robby) choose verses ahead in Settings → Weekly verse (audit-logged); a week nobody chose uses the starter list in rotation (have the owner read it). Anyone can hide it for themselves; nothing is tracked or required. Rules in `shared/verses.ts`.
- **Position & shift preferences:** Favorite / Fine / Rather not per position, plus mornings / evenings / no preference. Employees or managers change them any time; shown on the schedule and team list. Not guarantees.

### 4. Time off
- Request types: **paid** and **unpaid**. Only **Store Managers and above** (Regional Managers, Admins/HQ) can take paid time off; everyone else requests unpaid. Enforced by the API.
- Employees request; the **store manager** approves or denies.
- Managers can enter a request for an employee.
- When approving a request that overlaps shifts, the manager chooses **Approve & remove shifts** or **Approve, keep shifts**.
- Show schedule conflicts on each request.

### 5. Team, reviews, raises, follow-ups
- Team list: hire date, role, wage, next review, next raise check.
- Default timing (configurable, not hard-coded):
  - Trainees: review and raise check at 90 days
  - Everyone else: review every 180 days; raise checks by role (see **Career ladder** below)
  - Show as "due" 14 days ahead
- Follow-ups: employee, note, due date, done (with an optional outcome note). Managers add their own any time.
- **Team records** *(decided by Dustin, Dec 16, 2026; `docs/team-records.md`)*: each person has a page (Team → a name) with their whole history, last 4 weeks, open follow-ups and, for their first 30 days, a new-hire checklist. **Reviews** are written (Speed, Quality, Teamwork, Reliability rated Needs work / Getting there / Solid / Standout, plus strengths and what to work on; areas in `settings.reviews.areas`) and set the last review date. **Coaching notes** (coaching, verbal warning, written warning) record what happened and what was agreed, with an optional check-in follow-up. The author can correct either for 7 days; both are audit-logged and never deleted. Employees never see them in v1; nobody opens their own record. The regional sees the latest review on raise requests. Rules in `shared/teamRecords.ts`.
- **Automatic follow-ups** *(decided by Dustin, Dec 10, 2026)*, created for the store manager with a summary of the employee (role, tenure, hours scheduled vs worked, late clock-ins, timecard problems, preferences, earlier follow-ups):
  - Trainees: every 2 weeks (the first 2 weeks after hire; the next is scheduled when one is done).
  - Baristas and Animals: every 3 months; Shift Leaders and Assistant Managers: every 2 months (the next is scheduled when one is done; a new role starts its own clock).
  - More than 3 late clock-ins (over 5 min after the scheduled start, from Touchpoint timecards) in any 30 days.
  - **Raise checks** *(decided by Dustin, Dec 10, 2026)*: raises are based on performance, not time in grade. After 90 days (Trainees) or 365 days (everyone else) at the same role and wage (`users.grade_since`: hire, last raise or last promotion), a Raise check follow-up asks the manager to decide. It closes only by **recommending** a raise or promotion (regionals and admins: making the change) or by **Wait**: a required note and a date 30/60/90 days out (up to 180), which creates the next raise check showing that note. A denied recommendation creates a new raise check 60 days out with the regional's note. A store manager's own raise check goes to their Regional Manager (`follow_ups.audience = 'regional'`, hidden from the manager). A Trainee or 2-month check-in within 14 days of a raise check is folded into it. Past-due ones at launch are spread over 4 weeks. Waits are audit-logged; 3+ Waits in a row show on the shop report (Trainees and Baristas only).
  - **Career ladder** *(decided by Dustin, Dec 16, 2026; `docs/team-records.md` §6)*: Shift Leader and up is leadership; most people stay at Animal, and that's normal. A typical shop: 1 Manager, 2–3 Assistant Managers, 2–3 Shift Leaders, several Animals and Baristas, Trainees always coming in. Timing per role in `settings.followUps.ladder` (`shared/followups.ts`), counted from the last promotion or raise:

    | Role | Check-in | Raise / promotion check | Longest Wait |
    |---|---|---|---|
    | Trainee | every 2 weeks | 90 days (ready for Barista?) | 180 days |
    | Barista | every 3 months | 6 months (ready for Animal?) | **60 days**, so nobody is left a year |
    | Animal | every 3 months | 6 months after the promotion (ready for Shift Leader?); after that, a pay check every 12 months | 180 days |
    | Shift Leader, Assistant Manager | every 2 months | 12 months | 180 days |
    | Manager | none | 12 months (by the regional) | 180 days |

    Baristas and Animals **write their review at the raise check, before deciding** (the review then isn't listed separately). Animals and leaders can be marked **Ready, waiting for a spot**: they go on the **leadership bench** (Regional overview and the person page; `users.bench_role`, kept only while they hold that role), and the next raise check is a pay check a year out. A manager can take someone off the bench; both are audit-logged.
  - Timing lives in `settings.followUps` (`shared/followups.ts`).
- **Team insights** *(requested by Dustin, Dec 16, 2026; `docs/team-insights.md`; owner to confirm the criteria)*: from Touchpoint timecards, the schedule and swaps, Crew shows a **Ready for the next role?** check (positions worked, on time, missed clock-ins, latest review, opens/closes, shifts in 90 days; criteria per role in `settings.insights`) on the person page and in every raise check, suggests review ratings and sentences, and gives the store manager up to 5 weekly **Suggestions** on the Dashboard (attendance slipping, hours vs wanted, one person on a position, stalled, bench, say thanks; Got it hides one for 30 days). Suggestions only, always with the numbers; employees never see them. Each person's page also shows **Trends**: shifts and positions by month, on time by month, review averages over time, and late or missed clock-ins in the 30 days before and after each coaching note (numbers only). Speed and Quality suggestions wait for Touchpoint sales. Rules in `shared/insights.ts`.
- **Training tracker** *(decided by Dustin, Dec 16, 2026; `docs/training.md`)*: from the shops' training packet. A Trainee's person page has a **Training** panel: Phase I is **8 training shifts** (3 Hot Bar, 3 Middle, then 2 Customer service) and four tests (Hot Bar, Middle, Customer service, Comprehensive) plus an evaluation; Phase II is 2–6 weeks with the **critical-thinking test 4–8 shifts after Phase I**, then **Ready for Barista** (opens the raise check now instead of at 90 days) or Not a fit. Managers record it (not covering AMs), with the trainer; tests are Passed or Retake only. **Crew never holds recipes, study material or test answers** (the repo is public). A Trainee's shift can be a **training shift** with a trainer (warning if the trainer isn't on); auto-schedule leaves out Trainees in Phase I; the dashboard lists Trainees and their next step. Rules in `shared/training.ts`.
- **Profiles** *(requested by Dustin, Dec 21, 2026; `docs/profiles.md`)*: everyone can add a **photo and a short bio** (300 characters) on **My profile**. Seen by the person, the store manager and regional over them, admins and the owner; **coworkers at the same location see photos, not bios** (on My schedule and the schedule builder); the leaders over them can add, change or remove either (the owner only his own). Shown on the person page, Team, the leadership bench, raise approvals and raise checks, and the owner's pages. Photos are cropped and shrunk in the browser and kept in D1 (`user_photos`). Rules in `shared/profile.ts`.
- **Wages are visible to Store Managers (their store), Regional Managers (their stores), Admins, and the accountant (Corey, the HQ timesheet approver) in the payroll report only.**

### 6. Raise & promotion approvals
- **Store-level promotions** *(decided by Dustin, Dec 16, 2026)*: **Trainee → Barista and Barista → Animal don't need the regional.** The store manager promotes directly (Promote in the raise check or Team → Edit; required note; not covering AMs). The wage rises to the new role's wage, never down; blank keeps the wage. **Admins set a wage for every role** in Settings → Rules (`settings.approvals.startingWageCents`); new hires start at it and recommendations start from it (never below what the person makes now). More than that is a recommendation as below. Audit-logged; regionals see it in the Manager report. Rules in `shared/promotions.ts`.
- Otherwise Store Managers **cannot** change wages or roles directly. They submit a **recommendation**: new role and/or new wage, plus a required note.
- It goes to that store's Regional Manager, who can adjust, approve, or deny (denial requires a note).
- The review screen shows the change, % increase, manager's note, and the employee's report card.
- Approval updates wage, role, last-raise date and `grade_since`, and starts a new raise check period. Recommending closes the open raise check.
- Managers can't recommend themselves or another Manager. Those go to the Regional Manager.
- **Regional Managers promote and approve on their own** *(decided by Dustin, Dec 16, 2026)*: their wage and role changes don't need an Admin's approval. Admins can also change anyone's role. (`settings.approvals.regionalChangesNeedAdmin` stays off.)

### 7. Touchpoint POS import
- Regional Managers and Admins upload a CSV (or paste rows) of sales data by hour and employee.
- Match column names loosely: Business Date, Hour, Employee / Employee ID, Net Sales, Transactions; optional Store, Station/Position, Avg Service Time.
- Show a preview before importing: column mapping, row counts, unmatched employees, skipped Sunday rows.
- Fill a missing position from the schedule. Reject rows for stores the user doesn't oversee. Re-importing the same hours replaces old data.
- The real export format is unknown; build the column mapping so it's easy to adjust.

### 8. Report cards & insights (managers and above only)
- **Store data** *(requested by Dustin, Dec 17, 2026; `docs/store-data.md`)*: the store manager's **Touchpoint data** menu item becomes **Store data**, a dashboard for their shop (regionals and admins too; not covering AMs): sales, orders, average ticket, sales per labor hour, labor cost and on time vs the period before; week by week; busiest hours; most and least efficient shifts; **at the register** per person (exact: every Touchpoint order carries its cashier, so orders, average ticket, add-ons, food and ring time per person); **top people by position** (rush-hour pace, an estimate, shown beside hours there, on time and latest review, never blended into a grade); the team's hours and attendance; the feed (Update now, which Touchpoint store, matching people). Regionals and admins also get Station workload setup at the bottom. *The Touchpoint data page was removed Dec 17, 2026 (Dustin): the automatic feed brings everything in, so there are no file uploads in the app; the upload API is kept in case it's needed again.* Rules in `shared/storeData.ts`; cashier totals saved by the feed in `touchpoint_cashier_days`.
- Letter grade (A–F) per position worked, compared with that store's average for the position.
- Scoring (placeholder, make configurable): orders/hour 40%, sales/hour 30%, service time 30%; 75 = store average.
- Strengths, areas to improve with coaching suggestions, best-fit positions.
- Top 3 per position; suggested strongest crew for busy periods.
- Most and least efficient shifts (sales per labor hour by Open / Mid / Close).
- Heat map: sales per labor hour by day and hour.
- **Employees do not see report cards in v1.** This may change later; keep it a permission setting rather than a hard rule.

### 9. Regional overview
- **Layout** *(decided by Dustin, Dec 17, 2026)*: a regional's menu is **Overview, Approvals** (Raises and promotions, Manager admin time; one count), **Reports, Hours & events**, then the store section headed by the **store picker** (it changes only the pages under it and keeps you on the same page; Hours & events has its own picker for regular hours). The Overview is **Needs you** (links to what waits on the regional, plus store managers' raise checks) and **one row per store**, most to do first: grade (click for the breakdown), this week's **projected sales**, scheduled **labor** dollars and **labor %** (scheduled labor ÷ projected sales, marked when over the shop's labor target, the same number as the Schedule page) with **last week's actual labor %** underneath (Touchpoint timecards and sales), and the top two things needing attention; a row opens the store. The leadership bench follows; the full grades table is on Reports → Shops.
- Per store: sales, sales per labor hour, labor cost %, average ticket, service time, labor hours, open manager items.
- Store comparison and top performers across assigned stores.
- **Manager report** *(requested by Dustin, Dec 10, 2026)*: per Store Manager, for Regional Managers (their stores) and Admins only, never the store managers themselves. Shows average time as a Trainee (hire to first promotion), Trainees now and how long, Trainees who left, and turnover (people who left ÷ average team size, per year, with reasons and how many left in their first 90 days), compared with the average across the viewer's stores. Each promotion or departure counts for whoever was Store Manager that day (`store_managers`). Deactivating someone requires their last day and a reason. Moves between stores aren't counted as turnover yet. Also *(requested by Dustin, Dec 16, 2026)*: **By store or By manager**, with **Growing people** (Trainee → Barista and Barista → Animal median days, training Phase I and II times and test retakes from the training tracker, leaders grown, people stalled: Trainees past 90 days and Baristas past 6 months) and **Keeping people** (Trainees now, left as Trainee, left, new hires lost within 90 days, turnover per year). Math in `shared/managerStats.ts`.
- **Shop grades** *(decided by Dustin, Dec 17, 2026; `docs/shop-grades.md`; built Dec 17, owner and Robby to review)*: an A–F grade per shop for regionals and admins, from five areas weighted People 30%, Sales & guests 20%, Cost control 20%, Reliability 15%, Manager follow-through 15% (admins can change weights and targets). Turnover is part of People. **A letter needs numbers in at least 4 of the 5 areas**, and nothing is scored for time before a shop used Crew *(Dec 23, 2026)*. Sales are graded on growth against the shop's own history. Warehouse ordering as a % of sales is left out (not accurate enough). A printed **shop check-in** that regionals and admins fill in at the shop and enter in Crew is to be built. People get a **scorecard** (Ahead / On par / Behind their shop, on the person page and in raise checks), never a letter grade. Grades are on the Regional overview and the Shop report; weights and targets in Settings → Rules (admins). Regionals read **How grades work** at the bottom of Reports → Shops (weights and how each number is scored, from the live settings; `gradeGuide` in `shared/shopGrades.ts`). **Printouts** (§4 of the spec): a check-in sheet per person (safe to show them: no wages, coaching notes or other people) and a one-page Store data summary (names only if the manager adds them); every print is audit-logged. Rules in `shared/shopGrades.ts` and `shared/scorecard.ts`.
- **Owner report** *(requested by Dustin, Dec 17, 2026; `docs/owner-reports.md`)*: regionals (their shops) and admins print or download (CSV) a report for the owner: all their shops, one, or a few side by side, over 13 weeks. Headline, shops at a glance, trends (first 4 weeks vs last 4), each shop's strengths and up to 3 **recommendations written from rules, not AI**, always with their numbers, and lists for upper management (money at stake, watch list, learn from, leadership bench, over capacity, weakest stretch). No wages per person or review/coaching text; names only on the bench. Audit-logged. Rules in `shared/ownerReport.ts`.
- **Reports** *(requested by Dustin, Dec 17, 2026)*: regionals and admins have one **Reports** menu item with tabs: Shops (shop report), Owner report, Managers, Payroll, Orders (`/reports/:tab`; old links redirect). **Regional managers** *(Dec 21, 2026; `docs/owner.md` §4)*: admins and the owner only, per regional: shop grade, evaluations done, raise and admin-time turnaround, late schedules and payroll, hired and left, bench (`shared/regionalStats.ts`). Overview and Raise approvals stay separate. Corey keeps his own Payroll report link. **Every tab prints** *(Dec 17, 2026)*: Print beside the tabs prints the page as shown (light theme always, Shadrach's Coffee header, "Printed by … · Confidential" footer, no buttons, wide tables shrunk to the page); each print is audit-logged. The Owner report keeps its own printable page. **Pick shops** *(Dec 17, 2026)*: every tab has the Owner report's shop picker (all my shops, one, or a few); the choice is shared by all the tabs, shown on the printout and logged with it; grades and averages still compare with all the viewer's shops, and the server only narrows to the viewer's own shops. **Pick dates** *(Dec 17, 2026)*: every tab but Payroll (still by pay period) runs on a chosen period (last week, 4 or 13 weeks, last or this quarter, year to date, last year, custom; a year or less) compared with the period before, the same time last year or custom dates, shown side by side ("was …"); the Shops checklist stays as of today (its Shop grades follow the dates). Managers and Orders get a **What to do** box (up to 3 recommendations from rules, with their numbers; `shared/reportRecs.ts`). Order deliveries before a shop's first Crew order aren't counted. Rules in `shared/reportRange.ts`. **More insight** *(requested by Dustin, Dec 17, 2026)*: two new tabs. **Labor** (schedule vs actual: clocked in early, out late or on days nobody was scheduled, beyond 5 minutes, with cost; overtime over 40 hours a Mon–Sun week at 1.5×, and who; people getting under 75% of the hours they asked for, counting weeks since hire; average pay by role against the role wages; raises and promotions in the period with their yearly cost; `shared/labor.ts`). **Promos & hours** (promo days, holidays and special hours against a typical day: the same weekday in the 4 weeks before, skipping other events; the rush window; each weekday's first and last open hour, sales against labor; `shared/events.ts`). The Owner report adds **Money and people** (discounts, comps, labor off the schedule, overtime, hired, left). Managers adds **Follow-through** (reviews written, raise checks decided vs waited, coaching notes and warnings, follow-ups done on time; counts only, never what was written). Shops adds no clock-ins, late clock-ins and swaps by weekday and by opens / mids / closes. Each has What to do recommendations from rules.
- **Monthly shop evaluations** *(requested by Dustin, Dec 21, 2026; `docs/shop-evaluations.md`; the owner to approve the items and cut-offs)*: the owner's Franchise Evaluation Scorecard, regrouped under his Shop Bonus Program categories (Linebusting, Hustle / speed, Shop culture, Health code; Outside is scored but not in the bonus), with what a 1, 3 and 5 look like printed under every item, timed cars, fines seen (phone, dress code) and new Health code items. Regionals (their shops) and admins print the sheet (Crew fills in the evaluator, store manager, who's scheduled and last visit's low items), walk the shop and enter the scores; grade A 4.5+, B 3.5+, C 2.5+, F below, and each section's 1–5 for the bonus. Any item scored 1 is a follow-up for the store manager due in 7 days. One per shop each calendar month: **Shop evaluations** in the regional's menu with a count, and Needs you. Store managers see their own shop's. Audit-logged; the evaluator can correct one for 7 days. Rules in `shared/evaluations.ts`.
- **Shop bonus** *(requested by Dustin, Dec 21, 2026; `docs/shop-bonus.md`; the owner to set cut-offs, fine points and amounts)*: the owner's Shop Bonus Program as a monthly score. Labor rate (30 points, the month's labor % against the shop's target, or a grade the regional sets with a note), Linebusting (20), Health code (20), Shop culture (15) and Hustle / speed (15) from the month's evaluation; a 5–1 earns 100/80/60/40/0% of the points; fines come off (phone, dress code, a complaint not won back within 3 days). Team A (Valley View, Southwest, Caraway) vs Team B (Hilltop, Nettleton, Red Wolf): the higher average wins the month once every shop is final; a quarter view for payouts (amounts still to come). Regionals and admins see every team shop; store managers their own card and the standings, and log complaints and whether they were won back. Admins and the owner change the rules on the page. *(Dec 21, 2026)*: Shop bonus is in the **owner's** menu, not the regional's; regionals still log fines, complaints and labor grades, opening it from Shop evaluations or Needs you. Audit-logged. Rules in `shared/bonus.ts`.
- **Shop report** *(decided by Dustin, Dec 10, 2026)*: a scorecard per store for Regional Managers (their stores) and Admins, never store managers. Manager tasks, scheduling, timecards, trend and team checks rated On track / Watch / Behind / No data, a Needs attention list and a Copy summary (no automatic sends). Thresholds in `settings.shopReport` (revised by Dustin Dec 10: rates where store size matters, at least 3 items before rating a response time, holiday and promo weeks skipped, build time not rated, stores show New for their first 4 weeks; tune from real data). See `docs/shop-report.md`; rules in `shared/shopReport.ts`.

### 10. Notifications (text)
- Schedule published, time-off decision, missed punch for a manager.
- **Regional Managers are never texted** *(decided by Dustin, Dec 10, 2026)*. Everything for them (raise requests, late payroll, admin time to approve, late schedules) is in Crew: nav counts, the Regional page and reports. `notify()` skips anyone with Regional access.

### 11. Payroll export
- **Pay periods:** every two weeks, paid Fridays (e.g., Dec 11 and Dec 25, 2026). A payday pays the two Mon–Sun weeks ending the Sunday before (Dec 11 pays Nov 23 – Dec 6). Settings: `payroll`.
- **Deadline:** store managers approve every timesheet and fix missing clock-outs, and HQ staff close out their own time, by **Tuesday 12:00 PM** of payday week.
- Reminders go to managers (and HQ staff with open time) Monday and Tuesday at 8 AM. At the deadline, any location not finalized is **logged as late** (audit log + `pay_period_notices`) and shows on its Regional Manager's payroll report and overview (no text); Corey is texted for HQ. Late stays marked even after it's finished.
- **Payroll report:** Corey (accountant) and admins see every location's status and hours per person per week and export all locations as one CSV. Regionals see their stores; managers see a banner on their dashboard.
- Export approved hours per pay period. The payroll provider and format are TBD. Build the export so the format can be added later without reworking timesheets.

### 13. Warehouse orders *(decided by Dustin, Dec 15, 2026; `docs/orders.md`)*
- An **Orders** drop-down in the side menu: **Place order** and **Transfer product** (next) for a shop's Store Manager, its Assistant Managers and anyone the store manager turns on in Team (`users.can_order`; checked on the server). Admins keep **Products** (add, retire) and can view orders on **Warehouse**; they don't change shops' orders. Regional Managers get the **Order report** (late orders, how late, changes, recent orders).
- Orders go straight to the warehouse by email (address and email service set later). Deliveries **Tuesday and Friday**, due **Monday / Thursday 12 PM**. Late orders are allowed, marked late, and shown on the **Order report** for Regional Managers (their stores) and Admins.
- Local shops and teams only: franchises (Conway), St. Bernards and SGC orders are left out (`settings.orders.storeIdsOff`). "Underground" in order emails is Downtown.
- A sent order can be changed as often as needed until its deadline (the warehouse gets an Updated order email); then it's locked. Repeat last order; up to 5 warehouse addresses; odd items go in the note; no pickup option. Admins get a view-only **Warehouse** page: every shop's order per delivery and a pick list. *(Dec 23, 2026, Dustin)*: admins also pick **Headquarters people who see and print the orders** there (`settings.orders.warehouseUserIds`; Print all); email is optional. The order email to the warehouse (dustin@ and order@, set in Products) is the pick list, with a printable PDF attached; replies go to the shop's email. Admins move, cancel or add delivery days (shops get a Got it alert). Orders are marked delivered automatically.
- **Transfers between shops** (built Dec 15, 2026): the giving shop records product it gave another local shop; the receiving shop **Confirms** or says **Doesn't match** (what arrived + a note), which a Regional Manager or Admin sorts out on the Order report. Products from the list only; menu counts, no texts. A transfer without product prices is priced by an Admin (Orders → Transfer pricing), never the regional; regionals see values for all shops or one shop on the Order report, with a CSV download. Rules in `shared/transfers.ts`.

### 12. Promo days *(proposed by Dustin, confirm scope with Robby)*
- Regional Managers enter promo days for their stores (Admins: any stores). Managers are alerted, the schedule grid highlights the day, and crew members see the promo on My schedule.
- *Decided by Dustin, Dec 10, 2026:* promos can be edited; optional rush window and extra-staff fields; no texts to crew; past and removed promos are kept.
- Full spec: **`docs/promos.md`**. Read it before building anything that touches promos, store hours/holidays alerts, or the employee schedule view.

---

## Build phases

Build in this order. Each phase should be usable on its own.

**Phase 1: Foundation**
Project setup, D1 schema and migrations, seed data (stores from `docs/stores.md`, sample people), phone sign-in, access levels and permission checks, audit log, team list.

**Phase 2: Replace When I Work** *(the goal for launch)*
Scheduling, time clock tablet, timesheets and punch fixes, time off, employee mobile view (my schedule, my time off, request time off), text notifications, payroll export, When I Work data import.

**Phase 3: Growth**
Reviews, raise-eligibility tracking, follow-ups, raise & promotion approvals.

**Phase 4: Performance**
Touchpoint import, report cards, insights, regional overview.

**Auto-schedule** *(built Dec 11, 2026 at Dustin's request; confirm with Robby)*: draft-week generator on the Schedule page, spec **`docs/auto-schedule.md`**, rules in `shared/autoSchedule.ts`. Store managers, regionals and admins can run it and change their store's rules. The labor % target, busy days and a live labor % on the Schedule page run on Touchpoint hourly sales (Robby's `touchpoint_hourly_sales`, from the Gross Revenue import and the automatic feed; `shared/sales.ts`); demo stores have 6 weeks of made-up sample sales, saved as a "Sample sales (made up)" import. Skill at each position comes from rush-hour pace (Store data's estimate, Dec 17, 2026); Hot Bar and Middle are staffed by the hour from Station workload.

**Shift swaps** *(decided by Dustin, Dec 16, 2026; `docs/shift-swaps.md`)*: crew give away or trade their own shifts in published weeks (not within 12 hours of the start); the store manager approves; leader spots go only to Shift Leaders and above; both people are texted on the decision. **No open shifts** for now.

**Later ideas (don't build yet):** labor budget targets with live cost while scheduling; open shifts; training for later roles (Animal, Shift Leader).

---

## Open questions

Don't guess on these. Build so they're easy to fill in, and ask Robby when one blocks you.

1. **Break rules:** lengths, paid vs. unpaid, when required. (Stores are in AR, TN, MS.)
2. **Employees under 18:** whether there are any, and the hour limits that apply.
3. **Paid time off policy:** who earns it is settled (Store Managers and above). Still open: how much, carryover, and whether payroll already tracks balances.
4. **Overtime:** confirm over 40 hours/week; whether to warn before someone reaches it.
5. **Payroll provider and export format.** Pay period and deadline are settled (see Feature 11).
6. **Regional assignments** for each store. For now Nathan Maddox oversees all of them.
7. ~~**Admin approval.**~~ Decided Dec 16, 2026: no. Regional Managers promote and change pay on their own; Admins can also change roles.
8. ~~**Assistant Manager and Shift Leader access.**~~ Decided Dec 16, 2026: Assistant Managers get the store manager's day-to-day tasks only while named to cover; Shift Leaders stay Crew (`docs/covering.md`).
9. ~~**Shift limits around opening hours.**~~ Decided Dec 10, 2026: 60 minutes each side, beyond that a warning (`docs/store-calendar.md`).
10. **When I Work export:** what can be exported and in what format.
11. **Touchpoint export:** need a real sample file.
12. **Report card weights and review/raise timing:** placeholders above.
13. **Launch date / When I Work renewal date.**
14. **Position colors:** the design system doesn't define colors for Window, Hot Bar, Middle, Line Buster, Floater yet. Look at the prototype's position colors (`p-win`, `p-hot`, `p-mid`, `p-lb`, `p-fl` classes) as a starting point, propose a set that fits the design system, and get Robby's OK. Short labels from the prototype: WIN, HOT, MID, LB, FLT.
