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

## 6. Career ladder and the leadership bench

*Decided by Dustin, Dec 16, 2026.* Shift Leader and up is leadership. Most people stay at Animal, which is normal: a
typical shop has 1 Manager, 2–3 Assistant Managers, 2–3 Shift Leaders, several Animals and Baristas, and Trainees
always coming in. Timing per role is in `settings.followUps.ladder` (Admin → Settings → Reviews & raises), counted
from the last promotion or raise:

| Role | Check-in | Raise / promotion check | Longest Wait | Review at the check | Bench |
|---|---|---|---|---|---|
| Trainee | 2 weeks | 90 days | 180 days | no | no |
| Barista | 3 months | 6 months | 60 days | yes | no |
| Animal | 3 months | 6 months after the promotion; then 12 months (pay) | 180 days | yes | yes |
| Shift Leader | 2 months | 12 months | 180 days | no | yes |
| Assistant Manager | 2 months | 12 months | 180 days | no | yes |
| Manager | none | 12 months | 180 days | no | no |

- **Baristas and Animals: review first.** The raise check asks for the written review before Recommend, Wait or
  Ready (any review dated from 30 days before the check was due counts). While that raise check is open, the review
  isn't listed separately under Reviews on the Dashboard.
- **Baristas: Wait up to 60 days.** The manager picks how soon to look again (some are close, some need a lot of
  work), but never more than 60 days out.
- **Ready, waiting for a spot** (Animals and leaders): closes the raise check, puts them on the **leadership bench**
  for the next role up, and sets the next raise check (a pay check) a year out. The Regional overview lists the
  bench per store, with how many already hold that role there; the person page shows it and has **Take off the
  bench**. On the bench only while they hold the role they were marked in (a promotion takes them off).
- **Shop report**: 3+ Waits in a row count only for Trainees and Baristas.
- Store managers can see their own shop's bench through the API (`/api/people/bench`); there's no screen for them yet.

## 7. Data

Migration 0023: `reviews`, `coaching_notes`, `users.last_sign_in_at`. Rules in `shared/teamRecords.ts`.

Migration 0024: `users.bench_role`, `bench_since`, `bench_note` (the leadership bench). Raise check decision `ready`. Timing
rules in `shared/followups.ts` (`DEFAULT_LADDER`, `timingFor`, `raisePeriodDays`, `reviewCountsForCheck`).
