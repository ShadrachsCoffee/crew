# Profiles: a photo and a bio

*Requested by Dustin, Dec 21, 2026. Built the same day.*

Each person can add a photo and a few words about themselves, so the people they work for can put a face to a name:
store managers, regional managers and the owner (on the leadership bench, people to thank, and when he looks someone up).

## 1. Who sees and changes it

| Who | Sees | Changes |
|---|---|---|
| The person | their own | their own (**My profile**) |
| Store manager | everyone at their shop | add, change or remove a photo or bio (a photo taken at the shop, or one that isn't right) |
| Regional manager | everyone at their shops | the same |
| Admins | everyone | the same |
| Owner | everyone | only his own |
| Coworkers at the same location, and an Assistant Manager covering it | **photos only** (not bios; Dustin, Dec 21) | nothing |
| Anyone else | nothing | nothing |

Checked on the server (`canSeeProfile` for bios, `canSeePhoto` for photos, `canEditProfile` in `shared/profile.ts`). A person who can't see a profile gets
"Person not found", and the photo list (`GET /profile/photos`) holds only the photos the viewer may see. Every change is
audit-logged (the bio's before and after; for the photo, added, changed or removed).

## 2. The photo and the bio

- **Photo:** picked from the phone's camera or photos. The browser crops it to a square and shrinks it to 400 px (a
  JPEG, usually 20–60 KB) before sending it, so phones on a slow connection upload fast. The server accepts only a JPEG
  under 200 KB. Photos are kept in the database (`user_photos`, base64), not a file bucket: one small picture per person
  doesn't need R2, and no new Cloudflare setup is needed. Move to R2 if photos ever grow.
- **Bio:** up to 300 characters; the hint suggests where they're from, what they're studying, their go-to drink and what
  they love about working here. Blank lines are trimmed; empty clears it.
- Without a photo, Crew shows the person's initials in a circle.

## 3. Where it shows

- **My profile** (Me menu, Headquarters menu, and the name at the bottom of the side menu for everyone).
- **Person page:** "About {name}" with the photo and bio at the top; Change photo or bio for the leaders over them.
- **Team** list, **leadership bench** (Regional overview and the owner's Leaders), **raise approvals** (each row, and
  photo and bio at the top of the review), and **raise checks** (photo and bio at the top).
- **Owner:** Find a person, a shop's people, Who could step in, At risk of leaving, People to thank (and the photo and
  bio on the thank-you card).
- The side menu shows your own photo next to your name.
- **Schedules:** My schedule (Everyone, and "Working with" under your shifts) and the schedule builder's people column.

## 4. Not in this version

- Cropping by hand: the photo is cropped to the middle square.
- Photos on printouts.
