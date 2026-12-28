# Lifestyle University Coach — Registration App

Two pages, plain HTML/CSS/JS (no build step), Firebase Auth + Firestore, single Firebase project.

| Page | File | For |
|---|---|---|
| Registration (QR link) | `index.html` | the public |
| Admin panel | `admin.html` | you and Tarek |

## Files

```
index.html            public registration page
admin.html            admin panel
css/base.css          shared look (green theme, buttons, modal)
css/user.css          registration page
css/admin.css         admin panel
js/firebase-config.js ← paste your Firebase config here
js/sanitize.js        cleaning of every piece of text (names, categories, CSV cells)
js/logic.js           filters, stats, recycle-bin timing (pure functions)
js/csv.js             CSV export (full backup) + safe import
js/common.js          small helpers, safe DOM builder (no innerHTML anywhere)
js/ui.js              popups: confirm, PIN, toasts
js/pin.js             security PIN (salted PBKDF2 hash, 5 tries then 60 s lock)
js/user.js            registration flow + token transaction
js/admin.js           login, live data, tabs, idle logout
js/admin-regs.js      registrations table, filters, bulk actions
js/admin-bin.js       recycle bin, Clean All Data
js/admin-io.js        Export / Import CSV
js/admin-settings.js  event name, link on/off, categories, PIN
firestore.rules       database security rules  ← publish these
_headers              extra security headers for Netlify
audio/                put reminder-hi.mp3 here (see audio/README.txt)
```

## One-time setup

1. **Firebase Console** → create (or reuse) a project → **Build → Firestore Database** → create in production mode.
2. **Authentication → Sign-in method** → enable **Email/Password**. Create the two admin users. Then **Authentication → Settings → User actions** → turn **off** "Enable create (sign-up)" so nobody else can make accounts.
3. **Firestore → Rules** → paste `firestore.rules` → **edit the two e-mail addresses in `isAdmin()`** so they match your admin users exactly → Publish.
4. **Project settings → Your apps → Web (`</>`)** → copy the config into `js/firebase-config.js`.
5. Upload the whole folder to Netlify / GitHub Pages / any static host.
6. Open `admin.html`, sign in. On the very first login the app creates the settings (event name, one category **General — ₹600**) and the token counter at 0. **The registration link starts CLOSED.**
7. **Settings tab**: check the name and price, set the security PIN, then press **Enable registration link**. Copy the link shown there into your QR generator.

## How it works

- **Event name** (Settings) is stored once and shows on the registration heading, confirmation screen, browser tab and in the CSV.
- **Tab team field** (Settings → Tab team field): an extra required question right after Name (default label "Tab Team Name"; rename it to "Owner name" or anything). Switch it off and it disappears from the registration page; switch it on and it comes back. It also appears as a column and a filter in the admin table, and in the CSV. Old registrations keep what people typed.
- **Forgot password** (admin login page): type the email, tap "Forgot password?", Firebase emails a reset link. Works only for emails that exist in Firebase → Authentication → Users.
- **Categories** (Settings → Categories & prices): rename, re-price, ＋ add, delete, then **Save categories**. The registration page updates instantly. Each registration stores the category name and price it was bought at, so later edits or deletions never change old records. Deleting a category that is in use shows how many registrations use it first. At least one category must remain.
- **Registration link** Enable/Disable: when disabled, people see "Registration has been closed. Please contact the admin." The database also refuses new registrations while it is disabled.
- **Tokens**: 0001, 0002 … taken inside one database transaction, so two people can never get the same number. If many people submit in the same second, the page automatically retries.
- **Recycle bin**: Delete moves a registration to the bin for 15 days (then it is removed automatically). Restore any time. Permanent delete / Empty bin / **Clean All Data** = Yes/No popup, then the security PIN.
- **Clean All Data** downloads a backup CSV first, deletes *everything* (live and recycle bin, because token numbers restart) and resets the next token to 0001. Settings and PIN are kept.
- **Export CSV** is a full backup (live + recycle bin, with *Deleted* and *Deleted At*). Each category gets its own `<name> Tickets` / `<name> Amount` columns. **Import CSV** restores each row to the right place, keeps deletion times, and moves the token counter up to the highest imported token.
- Admin signs out automatically after 30 minutes without activity.

## Security notes

- Every name/category/event text is cleaned (`sanitize.js`) before saving, and is only ever shown with `textContent`; the pages contain no inline scripts and a Content-Security-Policy blocks any script not from your own files or Google's Firebase CDN.
- CSV cells starting with `=`, `+`, `-`, `@` are prefixed with `'` on export so Excel/Sheets can't run them.
- The database rules let the public only *create* a registration, and only if: the link is enabled, the category names/prices match the live settings, totals add up, the status is Pending, and the token is exactly the next number. The public cannot read, change or delete anything. Only the e-mails listed in `isAdmin()` can.
- The PIN stops accidental/curious deletes from a shared logged-in laptop. It is a safeguard in the screen, not a second server lock: the real protection is the admin login.
- Anyone with the link can still submit fake registrations while it is open (no login = no way to stop it completely). If that ever becomes a problem, turn on **Firebase App Check** (reCAPTCHA) for Firestore, or disable the link.

## Voice reminder

Record your Hindi message, save it as `audio/reminder-hi.mp3`. The page also shows the same reminder as text (English + Hindi).
