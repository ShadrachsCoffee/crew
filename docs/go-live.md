# Going live with real people

Crew moves from demo data to real people on a **new, empty database, `crew-live`** (created Dec 17, 2026). The demo
database, `crew-db`, is kept untouched as a backup and is no longer served. Nobody signs up: each person is added by
someone above them, then signs in with a text code.

| Who | Adds |
|---|---|
| Admins (Robby, Dustin, Larry) | Admins and Regional Managers, and assign each regional's stores |
| Regional Managers | Store Managers, Assistant Managers and crew, at their stores |
| Store Managers | Their own crew: Trainee, Barista, Animal, Shift Leader |

## Steps

Run the commands from the repo, on the branch that switches Crew over (`go-live`), **before** it's merged.

### 1. Set up the live database
```bash
npm run live:migrate        # builds every table in crew-live (answer Y)
npm run live:stores         # the 15 stores from docs/stores.md, their hours, Nettleton = Touchpoint sc003
npm run live:first-admin    # asks for your name and mobile number, right in your terminal
```
Both `live:` scripts are safe to run again. Your number goes straight from your terminal into the database: it's never
saved in the repo or shown to anyone else. Add `-- --local` to try either one on your own computer first.

The warehouse product list comes with the migrations. Conway is left out of warehouse orders, as before.

### 2. Twilio (sign-in texts)
1. Create a Twilio account (twilio.com) and add a payment method.
2. **Verify → Services → Create**, named "Crew". Copy its Service SID (starts with `VA`).
3. From the Twilio console's home page, copy the Account SID (`AC…`) and Auth Token.
4. Save them as secrets (each command asks for the value; paste it there, never in chat or a file):
```bash
npx wrangler secret put TWILIO_ACCOUNT_SID
npx wrangler secret put TWILIO_AUTH_TOKEN
npx wrangler secret put TWILIO_VERIFY_SID
```
Sign-in codes go through Twilio Verify, which doesn't need carrier registration.

**Notification texts** (schedule published, time-off decisions, reminders) need a Twilio phone number registered for
business texting (A2P 10DLC, about 1–3 weeks to approve). Until then they're kept in Settings → Text log instead of
sent. Once approved: `npx wrangler secret put TWILIO_FROM_NUMBER` (the number, like `+18705551234`).

### 3. Automatic database updates on deploy
Cloudflare → Workers & Pages → crew → Settings → Build → **Deploy command**:
```
npx wrangler d1 migrations apply crew-live --remote && npx wrangler deploy
```
New database changes then apply on every deploy, so nobody has to remember `npm run db:migrate:remote`.

### 4. Switch over
Merge the `go-live` pull request. Crew then uses `crew-live` and texts real codes. The demo accounts list on the
sign-in page goes away, and the automatic Touchpoint feed turns on.

### 5. First sign-in and the people under you
1. Sign in at crew.shadrachscoffee.com with your number. The code comes by text.
2. **Team → Add team member**: Dustin and Larry (Access: Admin), Nathan (Access: Regional Manager), Corey and
   Caroline (Headquarters).
3. Open Nathan in Team and tick his stores.
4. Nathan adds each Store Manager. Each Store Manager adds their crew.

### After go-live
- **Touchpoint:** an admin picks each shop's Touchpoint store on Touchpoint data (Nettleton is already sc003). People
  match to their Touchpoint timecards by name; anyone left over is matched there by hand.
- **Shop details:** store managers set their Shop layout in Store settings; regionals check store hours and holidays.
- **HQ timesheet approver:** once Corey is added, an admin chooses her in **Settings → Headquarters**. She approves
  every HQ timesheet, her own included, after staff finish their time by Tuesday 12 PM.
- **Local development** uses `crew-live`'s local copy with demo data (`npm run db:migrate:local`, then
  `npm run seed:build && npm run db:seed:local`) and `AUTH_MODE=demo` in `.dev.vars`. There's no command to seed the
  live database any more: it would replace everyone.
