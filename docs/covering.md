# Covering for the store manager (Assistant Managers)

*Decided by Dustin, Dec 16, 2026 (CLAUDE.md open question 8). Details marked "default" are Dustin's to confirm.*

When the store manager is away (vacation, sick, a busy week), an **Assistant Manager covers** for set dates and gets
the manager's day-to-day tasks for that store, only for those dates. Shift Leaders stay at Crew access (plus ordering
if the store manager turns it on). Outside a cover, Assistant Managers have Crew access, as today.

## 1. Naming someone to cover

- **Who names them:** the Store Manager (their store), the Regional Manager (their stores) or an Admin.
  Store settings → **Covering**.
- **Who can cover:** an active Assistant Manager at that store.
- **Dates:** a first and last day, starting today or later; at most **31 days** per cover (default,
  `settings.covering.maxDays`); up to 13 weeks ahead. More than one Assistant Manager can cover the same days.
- It **ends on its own** after the last day. The store manager can end it early or remove one that hasn't started.
- The Assistant Manager gets a **text** when named ("You're covering for <manager> at <store>, Dec 20–27") and sees a
  banner in Crew while covering.
- Starting and ending a cover are **audit-logged** (it changes permissions).
- The store manager keeps full access the whole time.

## 2. What the Assistant Manager can do while covering

| Area | Can do |
|---|---|
| **Approvals** | Approve or deny time off (including Approve & remove shifts), shift swaps (they see the swap reason, like the store manager, default) and availability changes; enter an unpaid time-off request for someone |
| **Schedule** | Build and edit shifts, copy, clear, use templates, run auto-schedule and Undo, publish (publishing on time is judged the same way) |
| **Attendance** | Log or disregard late / no clock-in flags, Undo, add notes to an attendance record |
| **Timesheets** | See timesheets (hours only), add and fix punches and missing clock-outs (a reason is required, audit-logged), approve weeks for payroll |

The Dashboard shows them Needs your attention for these areas only, the schedule weeks and today's schedule.

## 3. What stays with the store manager (default)

- **Wages** (hidden everywhere, including auto-schedule and timesheets), raises and promotions
- Team: adding, editing or deactivating people, person pages, reviews, coaching notes, follow-ups, raise checks,
  suggestions
- Store settings, shop layout and auto-schedule rules
- Who can order, the store calendar and its alerts, Touchpoint imports, the payroll deadline banner (the payroll report shows wages)

## 4. Never about themselves or the store manager

A covering Assistant Manager can't decide anything about themselves or the store manager: time off, swaps they're part
of, availability changes, attendance flags, punches or timesheets. Those are hidden from their lists and wait for the
store manager (or the regional).

## 5. Data

Migration 0026: `covers` (store, Assistant Manager, first and last day, who named them, when, ended early by/at).
Rules in `shared/covering.ts`. The server checks every covered request with `requireStoreWork()`; everything else still
needs `requireManager()`.
