# Store data

*Requested by Dustin, Dec 17, 2026. Replaces the store manager's "Touchpoint data" menu item. Confirm with Robby.*

One easy-to-read dashboard for a shop: what Touchpoint says about sales and labor, what Crew knows about the team, and who's strongest at each position. For the store manager (their shop), the regional (their shops) and admins. Not covering Assistant Managers (it shows labor cost). Crew never see it.

The feed status, **Update now**, the shop's Touchpoint store and **matching people** are at the bottom of Store data. *Dec 17, 2026:* the Touchpoint data page (file uploads, history) was removed for everyone; regionals and admins get **Station workload setup** at the bottom of Store data instead.

## 1. Where the numbers come from

| Data | Source |
|---|---|
| Net sales by hour | `touchpoint_hourly_sales` (feed or Gross Revenue upload) |
| Orders, average ticket, per person at the register | **New:** `touchpoint_cashier_days`, one row per shop, day and cashier, read by the feed from the shared database's `orders` and `order_lines` (every order carries the cashier who rang it; checked Dec 17, 2026: every order's cashier is a Touchpoint employee) |
| Who was on the clock | Touchpoint punches |
| Who worked which position | The published schedule (shift segments), where it overlaps the clock |
| Labor cost | Clock hours × each person's wage |
| On time, missed clock-ins, latest review | Crew (attendance, team records) |

Shops whose register uses one shared login and no timecards (Linwood Drive, Trumann, Mt Home on Dec 17, 2026) get shop numbers only; the per-person register section says so.

### Cashier day (per shop, day, cashier)
- **Orders:** traffic as insights defines it: paid orders with sale items (not unpaid, not gift-card only).
- **Sales:** `net_sales_cents` (after discounts).
- **Items, drinks, drinks with a paid add-on, orders with food.**
- **Ring time:** seconds from opening to closing the order, counting orders between 5 seconds and 10 minutes.
- Backfill: a new `cashiers_hash` on `touchpoint_feed_days` makes the feed read cashier totals for days it already finished, without rewriting their punches or sales.

## 2. The page

Period: **Last week · Last 4 weeks · Last 13 weeks**, compared with the same length just before.

1. **Tiles:** Net sales, Orders, Average ticket, Sales per labor hour, Labor cost %, On time. Each with the change from the period before.
2. **Week by week** (last 8 weeks): sales, orders, average ticket, labor hours, sales per labor hour, labor %.
3. **Busiest hours:** average sales by weekday and hour, and sales per labor hour (pale = likely more people than needed, dark = may need another).
   - **Station workload** *(moved here from its own page, Dec 17, 2026, at Dustin's request)*: people needed at Hot Bar and Middle by weekday and hour, the busiest station-hours, and which station the auto-schedule's midday shift goes to each weekday. Always the last 4 weeks (it doesn't follow the period picker). People needed never go past what a station can use (2 per hot bar, 4 at Middle); an hour with more work than that shows **+** and "over capacity": more people won't help, so service will be slower there. "How this is worked out" shows the station timing read-only. The setup (station timing and capacity, measured pace, drink mix on file) is in **Station workload setup** at the bottom of Store data for regionals and admins (`docs/touchpoint-import.md` §3). The old Station workload link opens Store data.
4. **Most and least efficient shifts:** sales per labor hour by day part (Open before 10 AM, Mid 10–2, Close after 2), with who worked.
5. **At the register (exact, from Touchpoint):** per person with at least 50 orders: orders, average ticket, add-on rate, food attach, ring time, each against the shop. Sorted by average ticket.
6. **Top people by position** (Window, Hot Bar, Middle, Line Buster, Floater), up to 3 each:
   - **Rush-hour pace (estimate):** in the shop's busiest hours, sales per person on the clock when they worked that position, compared with usual for that weekday and hour. Needs 10 rush hours at the position; thin records are pulled toward usual so a few lucky hours can't make someone #1.
   - Alongside, never blended: hours at the position, on-time %, latest review average.
   - Window also shows the register numbers above.
7. **Team:** hours worked vs scheduled, on-time %, missed clock-ins, and people not matched to Touchpoint.
8. **Touchpoint feed:** last update, and matching people (the store manager's part of the old page).

Everything is shown with its numbers; nothing is hidden behind a grade. Employees never see this page (CLAUDE.md feature 8).

Rules in `shared/storeData.ts`.
