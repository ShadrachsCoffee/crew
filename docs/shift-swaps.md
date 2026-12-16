# Shift swaps

*Decided by Dustin, Dec 16, 2026 (moved up from "Later ideas"). Confirm with Robby.*

Crew hand off or trade their own shifts in Crew instead of texting the manager. The store manager approves every
change. **No open shifts**: a manager can't post a shift for anyone to claim (decided by Dustin, Dec 16, 2026).

## 1. Two kinds

**Give away.** On My schedule (Just me or Everyone), a crew member taps **Give away** on one of their shifts and says why.

**Why they want to swap** is required for both kinds and is seen only by the store manager (and regionals and admins
who approve), never by teammates (decided by Dustin, Dec 16, 2026).
- It shows under **Shifts you can pick up** on My schedule for teammates at that store who can work it (section 3).
- The first teammate to tap **Pick up** claims it; it then waits for the store manager.
- Until the manager approves, the shift stays with the person giving it away. They can cancel any time before then,
  and the person who picked it up can let it go (it goes back up for grabs).

**Trade.** A crew member picks one of their shifts and one of a teammate's shifts in the same week.
- The teammate sees **Trade asked** on My schedule and can **Accept** or **Decline**.
- An accepted trade waits for the store manager; approving swaps the two shifts.

## 2. Limits

- **Published weeks only.** Draft weeks still change.
- **12-hour cutoff:** a shift can't be given away or traded within 12 hours of its start. After that it's a call-off:
  call the manager. Claims, accepts and approval are allowed until the shift starts; then the request expires.
- Shifts at the person's own store only.
- If the manager edits, moves or deletes a shift, any open request on it is cancelled.

## 3. Who can take a shift

Checked on the server when a shift is listed, claimed, accepted and approved.

**Blocked:**
- Approved time off that day
- Already working at that time
- Over 8 hours that day or over 40 hours that week with the new shift (for a trade, without the shift they give up)
- **Leader spots:** when the person giving it up is a Shift Leader or above and no other Shift Leader or above is on
  during that shift, only a Shift Leader or above can take it.

**Shown to the manager as warnings when approving:** outside the person's availability, a position they'd rather not
work, a day they asked off (not decided yet).

## 4. The store manager

- **Shift swaps** first in Needs your attention on the Dashboard, a **Shift swaps to approve** panel at the top of the Schedule page (where regionals and admins see them too), and a count on Schedule in the side menu.
- Each request shows who gives and who takes, the shift(s), any warnings, and hours that week before and after.
- **Approve**, or **Deny** with a required note. Nobody approves a request they're part of (a store manager's own
  swap goes to their Regional Manager or an Admin).
- Approving moves the shift(s), marks the week "edited since publishing", writes an audit row and texts both people.
  Denying texts both people with the note.

## 5. Texts

- Nothing when a shift is up for grabs or a trade is asked (it shows in the app).
- Both people get a text when the manager approves or denies.
- Managers see requests in the app only. Regional Managers are never texted.

## 6. Built (Dec 16, 2026, `dustin-1216`)

- API `worker/src/routes/swaps.ts` (`/api/swaps`); screens `web/src/pages/Swaps.tsx` (My schedule and the manager panel).
- Approving re-checks both people; if someone can no longer take it (for example they picked up another shift since),
  Approve is refused and the manager denies it instead.
- For a trade, "hours before" counts the shift each person gives up; "after" counts the one they take.
- Migration 0022 (`shift_requests`). Texts are kind `shift_swap`.

## 7. Data

`shift_requests`: store, kind (`give` | `trade`), shift, from user, target shift (trade), to user (once claimed, or
the trade partner), status (`offered` → `waiting` → `approved` / `denied`; `asked` → `waiting` for a trade; or
`declined`, `cancelled`, `expired`), notes, who decided and when. Rules in `shared/shiftSwaps.ts`.
