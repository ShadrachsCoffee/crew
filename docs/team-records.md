# Team records: reviews, coaching notes, the person page and new-hire checklist

*Requested by Dustin, Dec 16, 2026. Defaults below are Dustin's call until Robby confirms; each is a setting or a
small change.*

Before this, "Mark done" on a review saved only the date, and a person's history was spread across Team, Follow-ups,
Attendance and Raise requests. This adds what a manager writes down about a person and one page to see it all.

## 1. Who sees it

- **Store Managers** (their store), **Regional Managers** (their stores) and **Admins**.
- **Never the employee** in v1: no reviews or coaching notes on crew screens (`settings.permissions.crewSeeReviews`,
  default off, not yet wired to any crew screen; same approach as report cards).
- **A store manager's own record** is kept by their Regional Manager: a manager can't open their own person page,
  review themselves or write a coaching note about themselves.
- Wages show only to those who already see them (CLAUDE.md feature 5).

## 2. Reviews

Replaces **Mark done**. A review has:
- **Date** (today by default; not in the future).
- **Ratings** for each area, 1–4: *Needs work*, *Getting there*, *Solid*, *Standout*. Default areas: **Speed,
  Quality, Teamwork, Reliability** (`settings.reviews.areas`, 2–8 areas).
- **Strengths** (required), **To work on** (required), **Goals until the next review** (optional), **Overall
  note** (optional).

Saving it sets the person's last review date, so the next review is due on the usual schedule (180 days; Trainees 90).
The author can correct it for 7 days; every save is audit-logged. Reviews aren't deleted.

The Regional Manager sees the **latest review** next to every raise or promotion request.

## 3. Coaching notes

A record of a conversation, separate from attendance (which covers lateness only).
- **Kind:** Coaching (a talk), Verbal warning, Written warning.
- **Date**, **What happened** (required), **What was agreed** (required).
- Optional **Check in on** date: creates a follow-up for that day.
- The author can correct it for 7 days; every save is audit-logged. Not deleted.

Questions for Robby (HR):
1. Should a **written warning** need the employee to acknowledge it in Crew? (Not built; employees don't see notes.)
2. How long does a warning **count**? (Today: shown on the person page for good, newest first.)

## 4. The person page

Tapping someone on Team opens their page (`/team/:id`) instead of the edit window:
- **Header:** name, role, store, hire date and time employed, wage (if visible), review and raise check due dates.
  Buttons: **Write review**, **Coaching note**, **Edit** (the existing window: details, pay, recommend a raise,
  deactivate).
- **New-hire checklist** (first 30 days, section 5).
- **Last 4 weeks:** hours scheduled and worked, late clock-ins (30 and 90 days), no clock-ins.
- **Open follow-ups.**
- **Availability and preferences.**
- **History**, newest first, filterable (All, Reviews, Coaching, Follow-ups, Attendance, Pay & role, Time off):
  hired, role changes, raise and promotion requests and decisions, reviews, coaching notes, finished follow-ups with
  their outcome, the attendance record (logged lates, no clock-ins, notes), approved time off, and leaving or coming
  back.

Nothing new is stored for the page itself; it gathers what Crew already has.

## 5. New-hire checklist

For anyone hired in the last 30 days, checked automatically:
- **Signed in** to Crew (`users.last_sign_in_at`, set at each sign-in).
- **Availability set.**
- **Preferences set.**
- **First shift scheduled.**
- **First check-in done** (the 2-week Trainee check-in, when there is one).

## 6. Data

Migration 0023: `reviews`, `coaching_notes`, `users.last_sign_in_at`. Rules in `shared/teamRecords.ts`.
