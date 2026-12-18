# Auto-schedule (draft week generator)

**Status:** built on `dustin-1211` (Dec 11, 2026) at Dustin's request; confirm with Robby. Code: `shared/autoSchedule.ts` (generator, rules, weights), `worker/src/routes/autoSchedule.ts` (API), `web/src/pages/AutoSchedule.tsx` (bar, Rules, Generate, Draft ready). Migration 0014 adds `auto_schedule_settings`, `auto_schedule_runs` and `shifts.source`.

**Decided by Dustin, Dec 11, 2026:** store managers can change their own store's rules (regionals and admins too). Openers start **30 minutes before opening** and closers stay **30 minutes after closing** (rule *Prep and cleanup time*, 0–60 min).

**Built on sales (Dec 16, 2026, at Dustin's request):** the labor % target, busy-day Floaters, the slow-day closing Middle and a live labor % on the Schedule page, all from Touchpoint hourly sales (`touchpoint_hourly_sales`: the Gross Revenue import and the automatic feed; `shared/sales.ts`). Demo stores have **6 weeks of made-up sample sales**, saved as a "Sample sales (made up)" import that real data replaces (`npm run seed:sales`). **Midday station (Dec 17, 2026):** the midday shift goes to whichever of Hot Bar or Middle has more drink work during its hours on that weekday, from Station workload (Touchpoint's hourly drink mix). Its note says why, e.g. "Midday (Middle is busier then)". Hot Bar without drink data or at a shop with no Middle. With the default station timings, Middle had more work from 10 AM to 4 PM at 14 of 15 shops in the week of Dec 8. **Skill (Dec 17, 2026):** from each person's rush-hour pace at the position (section 5, Step 2). **Not built yet:** manager float shifts on the busiest days, and leader rotation swaps. Undo removes everything the latest run made and puts back what it replaced; only the latest run for a week can be undone.
**Source:** the prototype's Schedule page (`reference/Crew Scheduler.html`: the auto-schedule bar, the **Rules** dialog, and **Generate this week**). Use it for behavior only. Don't copy its code.
**Still being tuned:** the rules and weights below are a starting point. Dustin is fine-tuning hard rules and weighted preferences next.

The generator builds a **draft** week for one store. Nothing is published automatically. The manager reviews it, edits any shift and publishes as usual.

---

## 1. Turning it on and running it

- Each store has an **Auto-schedule on/off** switch on the Schedule page. Store Managers, Regional Managers and Admins can use it. Crew members never see it.
- When it's on, the bar shows **Generate this week**, a **Rules** button and a one-line summary of the active rules (for example "no 3 days in a row in one position · no 3 Saturdays in a row · max 2 managers/AMs at once").
- **Generate this week** opens a dialog:
  - If the week already has shifts, the manager picks **Replace the N current shifts** or **Keep them and fill the gaps**.
  - If the week is already published: "Changes stay in draft until you republish."
- After generating, a **Draft ready** summary appears (section 6) with an **Undo** button that puts the previous shifts back.
- Generated shifts are marked **Auto** and carry a note explaining why they exist ("Opener", "Morning rush", "Promo: Peppermint menu launch", "Rotation", etc.).
- The hard rules and the per-store rules also **warn while a manager edits shifts by hand** (for example "This would be Jordan's 3rd day in a row on Hot Bar.").

---

## 2. Inputs

- Store hours by weekday, holidays, closures and special hours (set by regional managers)
- Promo days (`docs/promos.md`)
- Each employee's **availability**: available days, from/to times, max hours per day, requested hours per week. (The prototype has one window per day. The real app now allows up to 3 blocks per day, so a shift must fit entirely inside one block.)
- Each employee's **preferences**: Favorite / Fine / Rather not for each position, and Mornings / Evenings / No preference
- Approved and pending time off
- Touchpoint data:
  - **Sales by day and hour** → how busy each weekday is compared with the store's average
  - **Drink mix** (hot / iced / blended, etc.) plus station timing → which station (Hot Bar or Middle) has more work at a given hour
  - **Report card scores by position** → who is strongest where
- Wages (for labor %)
- Shifts already on the schedule, including earlier weeks (for streak rules)

### Drink-to-station mapping (from Dustin)
- Hot drinks → Hot Bar (built fully there, handed to Window)
- Iced → Hot Bar + Middle (Hot Bar builds it, Middle adds cup and ice, pours, lids, passes to Window)
- Blended, Shaddy Pop, Rad Shad, Lemonade, Pour over, Coffee, Cali Freeze → Middle (blended made from a prepared base)
- Baseline 1–2 minutes per drink until there's per-store data. Station timing can be adjusted and reset to defaults.

---

## 3. Always applied (hard rules, can't be turned off)

- **Never outside someone's availability** *(decided by Dustin, Dec 9, 2026)*. Each generated shift must fit entirely inside one of that person's availability blocks for the day and within their **max hours** for that day. If nobody is available, the slot is left unfilled and listed in the summary; the generator never stretches someone's hours to fill it. This is stricter than manual scheduling, where going outside availability is only a warning (Feature 3 in CLAUDE.md).
- Not on **approved time off**
- Inside **store hours**, and not on closed days or Sundays
- **8 hours a day at most, and no overlaps** *(decided by Dustin, Dec 16, 2026; replaces one shift per person per day)*. Two shifts in one day are fine, for example a student free 5:30–10a and 1–10p working 7–10a and 1–4p, as long as the day adds up to 8 hours or less (or less than that if their max hours for the day is lower).
- **No shift under 3 hours** *(decided by Dustin, Dec 16, 2026)*. A hard rule, not a store setting.
- For **hand-built** shifts both of these are only warnings: the manager sees them and can press Schedule anyway.
- **40-hour weekly cap**
- **12-hour max per shift.** With the 8-hour day above, generated shifts are 3–8 hours. A slot over 8 hours is retried as 8 hours.
- **A Shift Leader or above** (Shift Leader, Assistant Manager or Manager) leads every opening and closing crew
- **Window is always covered:** if an opening or closing crew's Window slot goes unfilled, someone on the same crew is moved from Floater, then Line Buster, Middle or Hot Bar, to Window
- Only days from today forward are scheduled

---

## 4. Per-store rules (Rules dialog)

| Rule | Default | What it does |
|---|---|---|
| Avoid **N** or more days in a row in the same position | On, N = 3 | Skips anyone who would hit N straight working days in one position. *Bends (decided by Dustin, Dec 15, 2026):* if no one else can take the shift, it's given anyway, marked "days in a row (no one else free)", and counted in the Draft ready summary |
| Don't allow anyone to work 3 Saturdays in a row | On | Skips someone who worked the last two Saturdays. *Decided by Dustin, Dec 15, 2026:* the store can turn it off, but when it's on it **never bends**: the Saturday shift stays open for the manager rather than break it |

The generator only builds a draft. The manager keeps full control: they can edit, move, add or remove any shift (generated or not) before publishing, and hand edits aren't held to these rules.
| No more than **N** managers / assistant managers on at the same time | On, N = 2 | Caps overlapping Manager/AM shifts |
| Managers & assistant managers work every position at least once a week | On | Strongly prefers leaders for positions they haven't worked yet this week. Afterward, swaps part of a leader's shift with a crew member on the same shift so the leader covers missing positions. The shift becomes a hybrid shift labeled "Rotation". Swaps must be 2+ hours, never leave a piece under 1 hour, never put a Trainee on Window and never break the same-position streak rule |
| Give managers & assistant managers first pick of Floater shifts | On | Adds Manager float shifts (10 AM, 6 hrs) on the busiest days that have no Floater, up to one per leader, and fills Floater slots with leaders first |
| Keep labor at or below **N%** of projected sales | Off, 20% | See section 5 |
| Take each person's favorite positions and morning / evening preference into account | On | Favorite position +16, Rather not −22; preferred time of day +16, opposite time −22 |
| Every day, schedule **N** openers and **N** closers | Off (3 openers; 3 closers, or 2 on slower days) | Sets the opening and closing crew size |
| Have at least **N** people on the floor for the morning rush, from **time** to **time** | Off (6 people, 6:30–9:30 AM) | Adds rush shifts until N people overlap the whole window. Extra positions in order: Line Buster, Floater, the busier station, the other station, Floater, Line Buster |
| Trainees can't open or close | Off | |
| Leave trainees off the schedule | Off | |
| Schedule leaders only (Managers, AMs, Shift Leaders) | Off | Shifts leaders can't cover are left open for the manager to fill |
| Add Hot Bar and Middle shifts where the drink work needs them, up to **N** a day | On, N = 2 | *Requested by Dustin, Dec 17, 2026; confirm with Robby.* Staff by the hour from Station workload (section 5). Does nothing without Touchpoint drink mix |
| Add extra people on promo days | On | See `docs/promos.md` |
| Aim for each person's requested weekly hours | On | Favors people below their requested weekly hours (default 32 if not set). Strong boost for anyone under half of it |

---

## 5. How a week is built

### Step 1: build the slots (shifts that need someone) for each open day
- **Openers:** opening time to ~8–9 hours later. Positions in order: Window, Hot Bar, Middle, then Line Buster, Floater, Hot Bar, Middle, Floater. The first slot must be a Shift Leader or above (any position).
- **Closers:** 8 hours before close to close, same position order, same leader requirement.
- If the store is open 8 hours or less, there's only an opening crew.
- **Morning rush** (when the rush rule is off): Line Buster from 30 minutes after opening for 6 hours, and Floater from 1 hour after opening for 6 hours.
- **Midday:** a 6-hour shift starting 4 hours after opening, at whichever station (Hot Bar or Middle) has more drink work in that window on that weekday (Station workload, from the last 4 weeks of hourly sales and drink mix), defaulting to Hot Bar.
- **Busy day:** if the weekday averages 8%+ above the store's average sales, add a 5-hour Floater from 10 AM.
- **Station caps** *(decided by Dustin, Dec 17, 2026)*: most people at once are 2 per hot bar, 4 at Middle, 1 per window, 1 Floater, 4 Line Busters. Admins can change them in Settings → Rules (`settings.stationCaps`, 1 to 10). After a day's crews are set, each extra (required ones first, then promo, rush, busy, midday) goes to its position only if there's room for its whole length; otherwise to the next spot with room (a drink extra only to the other drink station, e.g. "Midday (Hot Bar is full then)"; never to Window), or it's left off, since another person wouldn't help. Opening and closing crews aren't changed.
- **Staff by the hour** *(Dec 17, 2026)*: Station workload says how many people Hot Bar and Middle need each hour on that weekday (last 4 weeks of hourly sales and drink mix ÷ the shop's capacity per person). Every shift planned above counts for an hour when it's on at half past; Floaters fill the bigger gap first; Window and Line Buster don't make drinks; a shop with no Middle counts all drink work at Hot Bar. Where a station is still short, an extra shift there covers the biggest gap, growing toward the next-biggest while those hours are short too: 3 to 6 hours, up to the rule's limit a day, noted "Extra Hot Bar (Station workload)". These are extras: filled after the morning rush and before busy-day Floaters and midday, and left off first after those to stay under a labor target. A slow day's dropped closing Middle can come back this way when the drink work needs it.
- **Promos and manager floats:** see section 4 and `docs/promos.md`.
- On holiday or special-hours days, slots follow that day's hours.

### Step 2: fill in priority order
Required slots before optional ones, leader slots first, then promo → manager float → morning rush → midday → busy day, by date and start time.

For each slot, every eligible employee gets a score. The highest score wins:
- **Skill at that position** *(Dec 17, 2026)*: with 3+ hours there in the last 13 weeks (Touchpoint timecards and the schedule), 75 plus their **rush-hour pace** from Store data (sales per person in the shop's busiest hours against usual for that weekday and hour: +6% = +6 points), capped at ±20 points; someone with hours but not yet 10 rush hours there counts as 75. Under 3 hours: 68, or 55 for Trainees. Pace is an estimate, so it nudges picks but never outweighs requested hours or preferences on its own. Report-card letter grades (feature 8) aren't used
- **Requested hours target** (±40, +30 if under half)
- **Preferences** (section 4)
- **Leader rotation and float boosts** (section 4)
- −80 if they've requested that day off and it isn't decided yet (was −35; raised by Dustin, Dec 15, 2026, so it happens only when no one else fits)
- −12 for a Trainee on Window or in a leader slot
- −6 for Managers (save them for management work)
- With a labor target: cheaper wages favored (−4 per $1/hr above the store average)
- −18 if they already have a shift that day (a second shift goes to them only when it suits better than someone who's off)
- −10 for a shift cut to fit someone's availability (below), plus +1 per hour of the piece, so longer pieces win
- A small random factor so identical weeks don't come out the same

Opening and closing crews are filled as a group, so the leader can be placed in whichever position suits them and the others shift around.

### Step 3: labor target (if on)
- **Labor %** = scheduled hours × each person's wage ÷ projected sales.
- **Projected sales** for each day: the average of the same weekday over the last 4 weeks that have sales (up to 12 weeks back). Closed days are 0; special-hours days are scaled by how much shorter they are than the regular day.
- *Cleaner projections (Dec 17, 2026):* earlier **holidays, special-hours days and promo days are left out** of that history (the next earlier normal week is used instead), so a slow holiday or a big promo doesn't move next week's normal day. **Promo days get the shop's promo lift:** the median, over its promo days in the last 26 weeks, of that day's sales ÷ the same weekday's normal average. It needs 2 past promo days with sales, is capped at +60%, and never lowers a day (no lift when promos didn't sell more).
- The whole week counts: shifts kept from before plus the new ones, even when generating one day.
- Required opening and closing crews (and the morning-rush rule's shifts) are always scheduled. Extras are then added in this order, each only while the week stays at or under the target: promo help, morning-rush Line Buster and Floater, station workload shifts, busy-day Floaters, midday (the first to go). Anything cut is listed in the summary.
- With a target, people paid more than the store's average are a little less likely to be picked (−4 per $1/hr above).
- **Busy days** (8% or more above the shop's normal day, the average of its regular open weekdays without holidays or promos; until Dec 17, 2026 it was the week's own average): a Floater 10a–3p (Line Buster if the shop has no Floater). **Slow days** (10% or more below): the closing Middle is left off, unless the openers/closers rule is on. A promo day with a lift can be busy; special-hours days are never marked.
- **Live labor %:** the Schedule page shows the week's labor % next to the shift count (accent color when over the target). Wage viewers only; a covering Assistant Manager doesn't see it.

### Step 4: rotation swaps and the Window check (section 3 and 4)

---

## 6. "Draft ready" summary

- Shifts created, total hours and the number left unfilled
- **Couldn't fill:** each open slot with day, time and position (or "Shift Leader or above"). With leaders-only on: "Left open for crew."
- **Labor:** cost ÷ projected sales = %, compared with the target. Warns when the minimum crews alone are over target
- **Left off to stay under target:** slots cut because of the labor %
- **Managers & assistant managers:** for each leader, positions still missing, number of Floater shifts and swaps made
- **Rules that changed who was picked:** for example "2 people kept off a position they'd already worked 2 days in a row; 1 person kept off a 3rd straight Saturday"
- **Preferences:** how many shifts landed in a favorite position or a Rather-not position, and how many landed at the preferred time of day
- **Below requested hours:** anyone more than 8 hours under their request
- **Undo** and **Review the schedule**

---

## 6b. Building faster *(requested by Dustin, Dec 16, 2026; new patterns need Robby's OK)*

- **Who can work this?** The shift window ranks the team for that day, time and position with auto-schedule's own weights (`shared/candidates.ts`): good fits first, then people with warnings (outside availability, asked off, over 8 hours a day or 40 a week, a Rather-not position), then those who can't (approved time off, overlap). Each shows hours so far against hours wanted and their preferences. One click picks them. Editing a shift shows **Replace with**, for call-offs.
- **Fill** on each Couldn't fill spot in Draft ready opens the shift window with that spot's day, times and position. Filled spots drop off the list.
- **Check before publishing** (`shared/scheduleCheck.ts`): the Publish window lists every shift on a closed day or outside store hours or availability, under 3 hours, over 8 hours a day, over 40 a week, on a day someone asked off, and every position with nobody on it, each with Open or Add. Never a block: the button says Publish anyway.
- **Shift templates:** each shop saves its usual shifts (name, times, position; up to 16) and picks them with one tap in the shift window.
- **Copy day** under each day header copies that day's shifts to other days of the week, skipping anyone off or already on.
- **Drag** a shift to another person or day to move it; hold Option (Alt) to copy. The server checks every rule as usual.
- **Lock** a shift in the shift window: Generate (replace) and Clear week leave it alone.
- **Generate one day** instead of the whole week (Build: Only Tue, Jan 5).
- **Fairness** (`shared/fairness.ts`): opens, closes and Saturdays per person over the last 4 weeks show under each person's hours (red when 2 or more above the team average). Auto-schedule scores people above average lower for closes (−6 each) and Saturdays (−6 each).
- **What managers change after generating** is tracked per run (kept as made, changed, removed, added by hand), shown in Draft ready and kept in the publish audit row, to tune the weights from real use.
- **Have a draft waiting** (store setting in Rules): at 6 AM on the Monday before a week's Saturday 7 PM deadline, the next week due is generated if it's still empty and was never generated. Nothing is published or texted; Draft ready says it was made automatically.

## 7. Data (suggested)

```
auto_schedule_settings   (one row per store; every rule above as a column, with defaults)
  store_id, enabled,
  same_pos_limit_on, same_pos_limit_days,
  no_three_saturdays,
  leader_cap_on, leader_cap,
  leaders_rotate_all, leaders_float_first,
  labor_target_on, labor_target_pct,
  use_preferences,
  crew_size_on, openers, closers,
  rush_on, rush_people, rush_start_min, rush_end_min,
  trainees_no_open_close, trainees_off, leaders_only,
  promo_extra, aim_requested_hours,
  updated_by, updated_at

employee_preferences
  employee_id, position, level ('like' | 'ok' | 'avoid')
  employee_id, time_of_day ('am' | 'pm' | 'any')

station_timing            (per store; minutes per drink type and station, with defaults)

shifts.source             ('manual' | 'auto'), shifts.note
```

*Split availability (Dustin, Dec 16, 2026):* people free in two blocks a day used to fit no slot, so they got almost no shifts.
- **Extras (rush, midday, promo):** if no one can work one in full, even at 4 hours, the biggest piece of it (3 hours or more) that fits inside someone's availability block is given to them, marked "fits availability (7a–10a)".
- **Opening and closing spots:** if no one can work a crew spot in full, it's split between two people: the first covers the opening end (or the closing end for closers) inside their availability, the second covers the rest. Both parts are at least 3 hours; if the second part can't be filled, neither is placed and the spot stays on the Couldn't fill list. Marked "first part" and "second part". The leader's spot isn't split.
- The Draft ready summary counts both under "Rules that changed who was picked".

*Tuned by Dustin, Dec 15, 2026:* Saturdays and promo days are filled first, then the other days by date, so people still have hours left for the hardest days. A rush or midday extra no one can work in full is retried as 4 hours from the same start and marked "shortened to 4 h".

Scoring weights (+16, −22, −80, etc.) should live in one config object, not scattered through the code, so they can be tuned. Changing settings is a permission-checked, audit-logged action. Generating a week is audit-logged with the settings used.

---

## Open questions

1. **Timing:** move auto-schedule into a build phase, or keep it under "Later ideas"? (Robby)
2. **Hard rules and weights:** Dustin is tuning these next. The weights above are prototype placeholders.
3. **Shift limits around opening hours** (CLAUDE.md open question 9): the generator currently keeps every shift inside store hours.
4. **Under-18 limits and break rules** (open questions 1 and 2) will become extra hard rules once answered.
5. **Report card data:** until Phase 4 (Touchpoint import) exists, every score uses the fallback (68, or 55 for Trainees), so placement ignores skill.
6. **Who can change the rules:** Store Managers for their own store, or Regional Managers and Admins only?
