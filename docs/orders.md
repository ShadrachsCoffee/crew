# Internal orders and product transfers

**Status:** proposed by Dustin Laster, Dec 15, 2026. **Warehouse orders and transfers built Dec 15, 2026** on `dustin-1215` (decisions below). Confirm with Robby.

### Decided by Dustin, Dec 15, 2026
- **Menu:** an **Orders** drop-down in the side menu with **Place order** and **Transfer product** (Products for admins). Regionals and admins also get **Order report** under their stores. The drop-down is a new menu pattern; get Robby's OK on the look.
- **Product list:** admins keep it in Crew (Orders → Products): name, unit, category, optional cost. Retiring a product hides it from new orders; past orders keep their own copy of each line.
- **Approval:** none. Orders go straight to the warehouse.
- **Order email:** set later by an admin (Orders → Products). Sending also needs `RESEND_API_KEY` and `EMAIL_FROM` as Wrangler secrets. Until both are set, Send saves the order as sent and shows the email it would have sent.
- **Delivery days:** **Tuesday and Friday.** Orders are due **Monday 12 PM** for Tuesday and **Thursday 12 PM** for Friday (store time). Settings `orders.deliveryWeekdays`, `deadlineDaysBefore`, `deadlineMinutes`. Days the store calendar marks closed aren't offered or counted.
- **Late orders:** allowed. They're marked late on the order, in the email subject, and on the **Order report** (Regional Managers: their stores; Admins: all): on time, late, no order and on-time rate per store over 4, 8 or 13 weeks. Each delivery counts once, by the first order sent for it; "No order" isn't counted against the rate, since shops don't always need one.
- One draft per store, saved automatically; once sent an order can't be changed (send another for anything forgotten). The store marks it **Delivered**.
- **Scope (Dustin, Dec 15, 2026):** our local shops and teams only. Franchise shops (Conway), St. Bernards and anything ordered from SGC are left out; shops keep ordering SGC items on MySGC. Admins switch shops on or off under Orders → Products ("Shops that order from the warehouse"); a shop that's off has no Orders menu and isn't on the order report.
- **How shops order today** (from the order emails, Dec 15, 2026): Monday and Thursday mornings by email to order@ and Dustin, usually a PDF of the shared Google Sheet order form (14 oz bags, 5 lb and 10 lb bags, teas & matcha, bagels, soda, other items) plus notes. About 1 in 5 come in after noon. Add-ons arrive as replies ("could we also add truvia?"), odd items as free text (scoops, cleaner, seasonal gift card sleeves), and some shops ask to pick up mid-week. "Underground" in those emails is Downtown.
- **Product list** (Dustin, Dec 15, 2026): the 59 items on the shops' order form (Caraway's copy, without 5 lb Dark French), in its sections, `shared/productList.ts`. Migration 0017 loads it once into an empty list on the live site. The form's "Delete later as SGC takes over" items are in **Until SGC takes over**; retire each when SGC takes it. Units for teas, bagels and soda are a guess ("each"); fix them in Products.
- **Changes after sending** (Dustin, Dec 15, 2026): a sent order can be changed as often as needed **until its deadline**; each change emails the warehouse an **Updated order** with the changes at the top and the whole order below. After the deadline it's locked; anything else goes as a new (late) order. Late orders can't be changed.
- **Repeat last order:** fills a new order with the last order's quantities (products still on the list).
- **Warehouse email:** up to 5 addresses (order@ and Dustin), entered with commas.
- **No "other item" line:** odd requests go in the order's note (Dustin, Dec 15, 2026).
- **No pickup option:** local shops always get delivery (Dustin, Dec 15, 2026).
- **Who does what** (Dustin, Dec 15, 2026): only a shop's **Store Manager**, its **Assistant Managers** and anyone the store manager turns on in **Team** (Warehouse orders; the manager can also turn an assistant off) place its orders. **Regional Managers** don't order; they get the **Order report** (their stores). **Admins** don't place or change shops' orders; they keep the **product list** (add new products, retire ones you stop; a new product goes at the end of its section) and can view every order on the **Warehouse** page (view only).
- **The order email is the pick list** (Dustin, Dec 15, 2026): sent to dustin@ and order@ (entered once under Orders → Products → Warehouse email; addresses aren't kept in the code). One line per item with a box to tick, grouped by section, the shop's note, and LATE when it's past the deadline. A change before the deadline sends an "Updated pick list" with the changes first. The pick list is also a **printable PDF** (US Letter, attached to every email): boxes to tick, sections, the shop's note, and Picked / Checked / Delivered by lines. **Print pick list** and **Resend email** are on the shop's sent orders and on the Warehouse page, which warns when an email didn't go. Replies go to the shop's email (set per shop on Products).
- **Orders on the Warehouse page instead of email** (Dustin, Dec 23, 2026): admins tick who at Headquarters **sees the orders** (Orders → Products → Who sees the orders; `settings.orders.warehouseUserIds`, audit-logged). They get **Warehouse orders** in their menu: every shop's order per delivery, the combined pick list, **Print all** (one PDF, each shop on its own page) and Print per order. View and print only: no resending, products, delivery days or changing orders. It ends on its own if they leave or move to a shop; the owner never sees it. Email is now optional: with at least one person ticked, shops aren't warned that an order wasn't emailed; with nobody ticked and no email service, they're told up front that nobody gets it yet. Nobody is notified of a late order or a change made after printing, so print after the noon deadline.
- **Delivery days** (Dustin, Dec 15, 2026): Admins move, cancel or add a delivery day on the Warehouse page. Every ordering shop gets a Got it alert (like special hours; no text), the day shows on Place order with the reason, and orders already sent move with it (a day with orders can't be cancelled, only moved). A moved day's deadline is noon the day before (Saturday for a Monday). Undo before the day puts it back. Days a shop is closed on its store calendar (Christmas, New Year's) are already skipped for that shop.
- **Delivered** (Dustin, Dec 15, 2026): orders are marked delivered automatically the day after their delivery day; there's no button.
- **Order report** (Regional Managers: their stores; Admins: all): on time, late, how late on average, no order, on-time rate, orders changed by the shop, last order; click a shop for its last 10 orders (late by how long, who sent it, items, changes). Totals across the shops at the top.
- **Transfers between shops** (built Dec 15, 2026; see §3): Orders → **Transfer product**.
- **Still to come:** costs per product (then dollar amounts on orders and transfers).
- Code: `shared/orders.ts` (deadlines, stats, email), `worker/src/routes/orders.ts`, `web/src/pages/Orders.tsx`, migration `0016_orders`.

Two things in one place for store managers and assistant managers:

1. **Warehouse orders:** build an order of product for their shop. It's emailed to the warehouse, which builds and delivers it.
2. **Transfers between shops:** shops already trade product to help each other out. The sending manager records what they gave; the receiving shop's manager confirms it arrived.

Costs come later: Dustin will add a cost per item, and then orders and transfers can show dollar amounts per store. Build so cost is an optional field from the start (integer cents, per CLAUDE.md).

---

## 1. Who can use it

| Who | Can |
|---|---|
| Store Manager, Assistant Manager | Their store: build and send orders, record transfers out, confirm transfers in |
| Regional Manager | Their stores: the Order report (no ordering; decided Dec 15, 2026) |
| Admin | The product list (add, retire) and the order email; the Warehouse page to view orders (no ordering or changing orders) |
| Headquarters people an admin picks | View and print every shop's orders on the Warehouse page |
| Crew (including Shift Leaders) | Nothing |

Assistant Managers have Crew access everywhere else (CLAUDE.md open question 8). This would be their first manager-level permission, so it should be a separate permission check, not a change to their access level.

## 2. Warehouse orders

- Pick items from a **product list** (name, unit such as case/bag/each, optional category, optional cost later), with a quantity for each. Optional note.
- Save as a draft, then **Send**. Sending emails the order to the warehouse address (an admin setting, e.g. `settings.orders.email`) with the store, who ordered, the items and the note.
- The order keeps a status: Draft, Sent, then **Delivered** (marked by the store when it arrives, or by the warehouse later if they get access).
- History per store; reorder from a past order.
- Audit-log sends and changes after sending.

## 3. Transfers between shops

**Built Dec 15, 2026.** Defaults chosen while building (confirm with Robby): products from the list only, odd items in the note (same as orders); dated today or up to 14 days back, never a Sunday; the sender can cancel until the other shop answers; unconfirmed after 3 days shows as late to the receiving shop and on the report; no texts (counts in the menu instead). Who: the same people who place the shop's warehouse orders. "Doesn't match" asks what actually arrived per item plus a note, and goes to the Regional Manager (either shop's) or an Admin, who marks it **Sorted out** with a note on the Order report. **Prices (Dustin, Dec 15, 2026):** a transfer whose products all have a cost is priced when it's recorded. Otherwise it waits on **Orders → Transfer pricing** (Admins, with a menu count): the admin enters a unit price per item and pushes it through, and can save those prices on the product list so later transfers price themselves. Regional Managers don't price. A transfer's value is unit price × what arrived (the receiving shop's count when it didn't match). Re-pricing is allowed and audit-logged.

**Report (Regional Managers: their stores; Admins: all):** the Order report's **Transfers between shops** section, for **All shops** or **one shop**: transfers, items, value moved and how many wait for a price; per shop what it gave, got and net (got − gave) in dollars, waiting, didn't match and no price yet; one shop's own transfer list; and **Download CSV** (one row per item with unit price, line value and transfer value). Over 4, 8 or 13 weeks.

Code: `shared/transfers.ts`, `worker/src/routes/transfers.ts`, `web/src/pages/Transfers.tsx`, migration `0020_transfers`.

- The sending manager records: the shop it went to, items and quantities, date, optional note.
- The receiving shop's manager (or assistant manager) sees it waiting and **Confirms**, or marks it **Doesn't match** with a note (wrong items or quantities). A mismatch goes to the Regional Manager to sort out.
- Unconfirmed transfers show as a count in the nav for the receiving shop.
- Once costs exist, transfers move that cost from one shop to the other in reports.
- Audit-log every transfer, confirmation and mismatch.

## 4. Open questions (ask Robby / Dustin)

1. **Product list:** where it comes from (a spreadsheet from the warehouse?) and who keeps it current.
2. **Order email address**, and whether the warehouse wants a CSV or PDF attached as well as the email.
3. **Order days and cutoffs:** can shops order any day, or is there a weekly cutoff and delivery day?
4. **Approval:** does an order need a regional's OK before it goes to the warehouse, or does it go straight out?
5. **Transfers:** should items be limited to the product list, or allow free text for odd items?
6. **Costs:** a single cost per item, or does it change over time (keep history)?
7. Should the warehouse get its own sign-in later to mark orders built and delivered?

## 5. Rough build

- Tables: `products`, `orders` + `order_items`, `transfers` + `transfer_items`; `settings.orders` for the email.
- Email sending: needs a provider on Cloudflare (for example Cloudflare Email Routing/Email Workers or a service like Postmark/Resend) and a Wrangler secret for its key.
- Pages: **Orders** (build, send, history) and **Transfers** (send, waiting to confirm, history) under the store's menu; admin page for the product list.
