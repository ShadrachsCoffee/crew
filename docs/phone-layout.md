# Manager screens on a phone

*For Robby to decide. Written Dec 16, 2026 after checking every store manager screen at iPhone width (375 px).*

Store managers will often use Crew on their phone. Most screens already fit. This note lists what was fixed and the
one decision left: **how the schedule should look on a phone.**

## 1. Already fixed (on `dustin-1216`, please OK)

These are small changes to how existing screens behave on a phone. Desktop and tablet are unchanged.

| Screen | Problem | Change |
|---|---|---|
| Dashboard (Store calendar alerts), Transfer product | Text squeezed into a thin column next to two buttons | On a phone, buttons that don't fit beside the text drop below it |
| Dashboard and Timesheets (missed punches), Team | Descriptions cut off ("Ended break without…") | On a phone they wrap to two lines |
| Attendance | Tab row made the whole page scroll sideways | The tab row scrolls by itself; the page fits |
| Timesheets | Six day columns: mostly scrolling sideways | On a phone: name, scheduled, worked, status. Tap a name for each day (as before) |
| Schedule | Only 2 days fit; names cut off | Narrower name column (nearly 3 days fit); names wrap |

Fine as they were: the shift window (with Who can work this?), Time off, Store calendar, Place order, Store
settings, Admin time.

## 2. To decide: the schedule on a phone

Today the schedule is the week grid on every screen size. On a phone about 3 of the 6 days fit; the manager swipes
sideways for the rest. Names stay pinned on the left. Everything works (add, edit, Who can work this?, publish), it's
just cramped.

**Option A: keep the week grid.** No new pattern. Good enough for quick checks and edits; harder for building a
week from scratch on a phone.

**Option B: a day view on phones (recommended).** Mon–Sat tabs across the top; the chosen day lists its shifts in
time order (name, times, position bar), with the coverage count and any empty positions, and **+ Add shift**. Tapping
a shift opens the same shift window as today. A **Week / Day** switch lets the manager go back to the grid. Laptop and
tablet keep the grid. Crew already see their store's schedule this way on My schedule → Everyone, so it would match.

**Option C: a person view on phones.** One card per person with their week (like the crew's My schedule). Good for
checking someone's hours; poor for seeing who's on at a time or what's uncovered.

Questions for Robby:
1. A, B or C?
2. If B: should the phone open in Day view by default, and remember the last choice per device?
3. Drag to move shifts doesn't work on a phone (touch). Fine to leave it laptop-only (the shift window can still move
   a shift to another person or day)?

## 3. Not changed

- Bottom bar on phones: Dashboard, Schedule, Time off, Timesheets; everything else is in the ☰ menu.
- Wide reports (regional overview, shop report, payroll report) weren't part of this check; they're for regionals and
  admins and are reviewed in "Before launch: review the regional reports".
