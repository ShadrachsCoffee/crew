# Touchpoint import: real report formats

**Status:** proposed by Dustin Laster, December 2026. **Timecard Audit Log import built on `dustin-1210`** (Dec 10, 2026): preview, name matching (remembered per person), flags, re-import replaces those days. **Gross Revenue, All Options, bulk import, import history and the station workload model built on `touchpoint-sales-mix`** (Dec 16, 2026), tested with made-up files only. Not done yet: matching sales to who was scheduled each hour (report cards, feature 8), the "other exports" below, the payroll report's missing-days warning, raw files to R2, and feeding the workload into auto-schedule. This fills in CLAUDE.md feature 7 and answers open question 11 ("Touchpoint export: need a real sample file"): the prototype was built and tested against **real Touchpoint exports** from store #101.
**Source:** the prototype's **Touchpoint import** page and station-workload model in `reference/Crew Scheduler.html`. Use it for behavior only. Don't copy its code.
**Auto-schedule uses these sales (Dec 16, 2026):** the labor % target and busy days read `touchpoint_hourly_sales`. Demo stores carry 6 weeks of made-up sample sales as a Gross Revenue import named "Sample sales (made up)"; a real import or the feed replaces them for the dates it covers.

**Sample files:** real exports contain employee names and sales. **Don't commit them to this repo (it's public).** Ask Dustin for them directly, or create anonymized copies.

**Who:** Regional Managers (their stores) and Admins.

---

## 1. Reports to pull from Touchpoint (weekly, per store)

| Report | What it gives Crew | How dates are known |
|---|---|---|
| **Gross Revenue** (by hour) | Sales by hour for each day of the week | Has no dates. The user picks the **Sunday the week starts on** |
| **Timecard Audit Logs** | Who worked when (clock in, clock out, shift edits) | Dates are in the file. Touchpoint allows only **7 days per pull** |
| **All Options** | Drink mix: how many hot, iced, blended, etc. | From the **file name** (e.g. `11_23_2026_-_11_28_2026`), or the user picks first and last day |
| All Options for a time window (optional) | Morning vs afternoon mix, e.g. 5:30–10a | Same, plus the hours covered |

Crew **recognizes the report type automatically** from its contents.

### Gross Revenue (by hour)
- CSV exactly as Touchpoint exports it: an "Hour of Day" column (0–23) and **Sunday through Saturday** columns, with a "Totals" row. Also accept the version without the header row.
- Reject it if the chosen week hasn't ended yet, or if the date isn't a Sunday.
- Check that the Totals row matches the sum of the hours ("Totals row doesn't match the hours").
- The preview shows totals per day, the busiest hour per day, and days with no sales ("No sales — counted as closed"). Sunday sales are skipped.
- Sales are matched to who was on the schedule each hour.

### Timecard Audit Log
- Required columns: **Employee Name** ("Last, First"), **Action**, **Role ID**, **Shift ID**, **Action Time**, **Shift Start**, **Shift End**. Times look like `11/23/2026 5:32:10 AM`.
- Rows are grouped by Shift ID. The last "clock out" or "edit shift" row sets the shift's final times.
- **Role ID → role:** Training mode / Trainee → Trainee, Barista, Animal, Shift Leader, Assistant Manager, Manager.
- Shifts under 15 minutes are ignored as duplicates.
- **Flags:**
  - **Missed clock-out:** the shift ends on a later day or runs over 16 hours. "Likely a missed clock-out; fix the time before payroll."
  - **Entered after the fact:** clocked out more than an hour after the shift end.
  - **Edited:** each "edit shift" action, with the new times.
- The preview shows shifts, people and hours on the clock, employees who don't match anyone in Crew, clock-ins with no clock-out yet, and the flags.
- **This is the source of in-shop hours** *(decided by Dustin, Dec 9, 2026)*. Store crew and managers keep clocking in on Touchpoint, so this import feeds **timesheets, attendance (`docs/attendance.md`) and payroll** for store staff, plus report cards and measured pace. Crew's own clock-in is only for HQ staff and managers' admin time (CLAUDE.md feature 2).
- Import at least **weekly per store** (7-day pulls). Before each payroll deadline, every day in the pay period must be imported. Show a "missing days" warning on the payroll report when it isn't.

### All Options (drink mix)
- Rows look like `group, option…, count, …`. Counts are read from the **"NM - Drink Style"** group (Hot, Iced, Blended, Cali Freeze, Deconstructed), plus Energy/Lemonade base, Shaddy Pop, Cold Brew/Nitro, Coffee Roast, Shakes, Kids, Tea, Espresso drink style, Reviver Smoothie and Water.
- **Older menu (before August 2026):** if the new groups are missing, drinks are counted from the size groups instead (e.g. "Iced Latte Sizes", "Hot Flavored Latte Sizes", "Iced Rad Shaddy Sizes"). Keep the old-group → drink-type mapping as a table the user can edit.
- Also counts espresso shots, toppings and 32oz drinks.
- **Station mapping:**
  - **Hot Bar:** hot drinks, kids hot, hot tea, hot espresso
  - **Both Hot Bar and Middle:** iced espresso drinks
  - **Middle only:** iced drinks made with a Rad Shaddy, Red Bull or lemonade base; Shaddy Pop; blended; Cali Freeze; shakes; smoothies; brewed coffee; cold brew; iced tea; water; kids cold
- Re-importing the same dates replaces them.

### Other exports
Sales by employee and generic time punches are still recognized by loose column names, as CLAUDE.md feature 7 describes (Business Date/Date; Hour/Time; Employee/Employee ID/Cashier; Net Sales/Sales; Transactions/Checks/Orders; optional Store, Position, Service time in seconds or m:ss; Clock In/Time In/Punch In).

## 2. Bulk import

- Select **many files at once** (weeks or months of Timecard, Gross Revenue and All Options) and import them together.
- Each file's type and dates are worked out from its contents and file name. Gross Revenue weeks are matched to timecard dates where possible.
- The preview lists every file with its type, dates, rows and any problems before anything is saved.

## 3. Station workload model

Used by the auto-scheduler (`docs/auto-schedule.md`) and the report card / heat map (feature 8). *Since Dec 17, 2026:* the people-needed grids are a section of **Store data** (`docs/store-data.md` §2), and the timing, capacity, measured pace and drink mix on file are in **Station workload setup** at the bottom of Store data (regionals and admins). There's no separate Station workload page or menu item.

**Seconds of hands-on work per drink** (defaults; adjustable per store, with "reset to defaults"):

| Step | Station | Seconds |
|---|---|---|
| Hot drink: shots, steam, build, toppings, hand to Window | Hot Bar | 90 |
| Hot tea or kids steamer | Hot Bar | 60 |
| Iced espresso drink: build, pass to Middle | Hot Bar | 60 |
| Iced espresso drink: cup and ice, pour, lid, pass to Window | Middle | 30 |
| Blended, Cali Freeze, shake or smoothie (prepared base) | Middle | 90 |
| Rad Shaddy, Red Bull or lemonade drink | Middle | 90 |
| Shaddy Pop | Middle | 90 |
| Brewed coffee, cold brew, iced tea, water or kids cold drink | Middle | 60 |

- **Capacity:** one person keeps up with **45 minutes of drink work per hour** (default).
- **Workload by weekday and hour:** hourly sales (last 4 weeks of Gross Revenue) ÷ sales per drink (from All Options over the same dates) = drinks per hour. Drinks × mix × seconds = minutes of work at Hot Bar and at Middle. Hour-specific All Options pulls are used for the hours they cover.
- **Heat maps:** people needed per hour at Hot Bar and at Middle (minutes ÷ capacity, rounded up to a whole person, since any drink work needs someone; anything over one person's hour needs another. Hovering a cell, or pressing and holding on a phone, shows how busy it is as a % of one person's hour), plus a list of the busiest station-hours.
- **Measured pace:** with a few weeks of timecards and sales for the same dates (at least 40 hours with crew on the clock), Crew measures the store's real capacity from its fastest busy hours (top 15% by drinks, then the top quarter by drinks per person). That gives minutes of drink work per person besides Window, kept between 20 and 60 minutes. The manager can click "Use N minutes for #101".

## 4. Permissions and data

- Reject rows for stores the user doesn't oversee. Skip Sunday rows.
- Keep an **import history** (when, who, stores, rows, report type).
- Raw uploaded files can go to R2. Parsed rows go to D1:

```
touchpoint_hourly_sales   store_id, business_date, hour, sales_cents
touchpoint_drink_mix      store_id, from_date, to_date, hour_from, hour_to (nullable),
                          hot_bar, middle, both, total, detail_json
touchpoint_timecards      store_id, user_id (nullable), touchpoint_name, shift_id,
                          business_date, in_at, out_at, role
touchpoint_flags          store_id, user_id, business_date, kind, text
station_timing            store_id, step, seconds;  store_capacity (store_id, minutes_per_hour)
imports                   id, user_id, kind, stores, from_date, to_date, rows, created_at
```

## 5. Automatic feed (built Dec 16, 2026)

Touchpoint data now comes in by itself. The shadrachs-insights sync is the **only** caller of the Touchpoint API at Shadrach's (one request at a time is allowed) and writes a shared D1 database, `touchpoint`. Crew binds it as `TP_DB` and only reads it (`worker/src/lib/touchpointFeed.ts`, rules in `shared/touchpointFeed.ts`):

- **Which shop is which:** each Crew shop picks its Touchpoint store (service ID, e.g. Nettleton Ave = sc003) in Automatic feed on Store data. Regionals (their stores) and admins. Audited. *(The Touchpoint data page and its file uploads were removed from the app Dec 17, 2026; the upload API remains.)*
- **When:** the hourly cron and **Update now** (at most once a minute per shop). Each run reads today, the last 3 days, and any day in the last 8 weeks not read yet or read before insights' nightly run finished it, up to 14 days. A day is only rewritten when its data changed. Days with nothing in the feed are left alone, so uploaded files for older days are kept.
- **Timecards** (`tp_timecards`, `tp_employees`) become Touchpoint punches, replacing that day's Touchpoint punches. Same rules as the Timecard Audit Log: under 15 minutes is a duplicate; over 16 hours or ending another day is a missed clock-out (left open, flagged). Then attendance and auto follow-ups run. The feed has no edit history, so "entered later" and "edited" flags still need the Audit Log file.
- **People** match by the remembered Touchpoint employee ID (`users.touchpoint_employee_id`), else by name when exactly one person has it (then remembered). The rest are listed for matching by hand (audited); matching re-reads every day.
- **People from another shop** (Dec 23, 2026): someone who helped at a shop, or moved there, is suggested when only one active person in Crew has exactly that name; a manager confirms it, because it decides whose pay the hours go to. The ID is remembered for that shop (`touchpoint_links`) and their home ID is kept. Their hours show on both shops' timesheets ("Helping from …", "+6h at …"); each shop approves its own hours, labor goes to the shop where they were worked, and overtime counts all their hours in the week once, at the home shop first. Store managers don't see a visiting person's wage.
- **Labor cost** uses the wage each person had that day (from the recorded pay changes), not today's.
- **Sales by hour** = insights' `orders.net_sales_cents` (paid orders, after discounts, no gift or VIP cards), which matches Touchpoint Peak's Net Sales exactly. Gross Revenue uploads were before discounts, so feed days read a little lower.
- **Drink mix** per day from `order_line_options` (sale lines, comps included), counted with the same groups as All Options.
- **Drink mix per hour** *(Dec 17, 2026)*: the same count for each hour (the order's hour), current-menu "NM -" drink groups only, saved as one-hour rows next to the day's row. Station workload uses each hour's own mix, so the morning's hot-heavy mix and the afternoon's iced and blended mix are counted separately (across all shops in early December: about 40% hot drinks before 9 AM, about 30% from 11 AM). Hourly rows older than 12 weeks aren't read. Uploaded All Options files are kept and still used where the feed has nothing. No All Options uploads are needed while the feed runs.
- Off while Crew uses demo sign-in (`TOUCHPOINT_FEED_ALLOW_DEMO=yes` in `.dev.vars` for local testing with made-up data).

## Open questions

1. Can Touchpoint **send these reports automatically** (API or scheduled email export)? If so, Crew could import them on a schedule instead of by upload.
2. **Matching names:** Touchpoint uses "Last, First". Should Crew store each person's Touchpoint name or ID to match reliably?
3. How far back should history be loaded before launch? (Dustin has July 2026 to now for #101.)
4. Confirm the station timing defaults and the 45-minute capacity with store managers.
5. **Who imports timecards, and how often?** Payroll now depends on it. Regional managers weekly? Store managers daily? Should store managers be allowed to import their own store's timecards?
6. **Fixing a missed clock-out:** correct it in Touchpoint and re-import, or allow a reasoned correction in Crew (audit-logged) that a later import won't overwrite?
7. **Breaks:** does the Timecard Audit Log include break punches? Break rules (open question 1) depend on it.
