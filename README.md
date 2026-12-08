# Voyage – Travel Planner

A single-file travel planner web app. No build step, no dependencies. Data is saved in your browser and can optionally sync to Google Sheets.

## Features
- **Multiple trips**: upcoming and past trips, with yearly travel stats (trips, days away, total spent)
- **Overview**: countdown, budget used, to-do and packing progress, notes
- **Essentials**: hotel address with a big **Show to driver** screen (local-language address), emergency numbers, embassy, live local time and time difference, plug type, language and phrases
- **Itinerary**: activities by day with map links. **Share** to WhatsApp, or save as a PDF
- **Map**: every activity as a numbered pin, coloured by day, with the hotel. Filter by day and open the day's route in Google Maps. A place that can't be found can be typed as coordinates (`35.71, 139.79`)
- **Weather** for each trip day (Open-Meteo, no key needed). Forecast up to 16 days ahead; further out it shows last year's weather on the same dates
- **Budget**: expenses in your home or the local currency (e.g. JPY), converted at the trip's rate (tap *Get today's rate*), plus a converter
- **Split bill**: add who you're travelling with, pick who paid and who shares each expense, and see who owes who. Mark payments as paid, or send the list on WhatsApp
- **Lists**: pre-trip **to-do** list with due dates (visa, insurance, bank, eSIM, currency…) and a **packing** list in sections with templates (Basics, Beach, City, Winter, Business, Umrah / Hajj)
- **Bookings & documents**: attach photos or PDFs of tickets and your passport. Stored on the device and optionally saved to **Google Drive**
- **Reminders**: each booking can have a time and a reminder. Flights get "online check-in opens" a day before and "leave for the airport" 3 hours before. The overview shows what's coming up, and the app can show alerts while it's open
- **Calendar**: add bookings to **Google Calendar** automatically (a "Voyage" calendar, kept up to date when you sync), one at a time, or download an `.ics` file for iPhone Calendar or Outlook
- **Interactive charts** on every tab (hover on a computer, tap on a phone to see the numbers; tap again to open):
  - Overview: plans per day and days away per year
  - Itinerary: day planner showing each activity by time
  - Budget: spending by category (tap to filter), spending per day or running total against the budget, and who owes who
  - Lists: to-do progress and packing by section
  - Bookings: timeline of all bookings
  - Settings: storage used
- **Tap any item to edit it**, and undo after deleting
- **Auto-sync** to Google Sheets, with a status dot in the header
- **Backup**: download and restore a file
- **Works on every device**
  - **Swipe left/right** between tabs: the next tab follows your finger and snaps into place. Tapping a tab slides it in from the matching side
  - iPhone and Android: bottom tab bar, notch and home-bar safe areas, no zoom-on-tap, the right number keypad, Android back button closes pop-ups
  - iPad, tablets and PC: floating side panel with a sliding highlight; hide it with the button at its bottom (or `\`) for more room. Two-column layout on wide screens, hover states
  - Keyboard: `1`–`6` switch tabs, `N` new trip, `Enter` adds, `Esc` closes
  - **Install to home screen** (Safari → Share → Add to Home Screen, or Chrome → Install app). Works offline after the first visit.
  - Printable itinerary (browser Print)

## Run it
Open `index.html` in a browser, or host it on GitHub Pages:

1. Repo **Settings → Pages**
2. Source: **Deploy from a branch** → `main` / `(root)`
3. Open `https://<your-username>.github.io/Travel-Planner/`

## Google Sheets sync (optional)
1. Create a new Google Sheet → **Extensions → Apps Script**.
2. Paste the contents of [`Code.gs`](Code.gs) and save.
3. **Deploy → New deployment → Web app**, Execute as **Me**, Who has access **Anyone**.
4. Copy the `/exec` URL into the app: **Settings → Save URL**.
5. Turn on **Auto-sync**. Changes save automatically, and opening the app on another device pulls the newest copy. **Push ↑** / **Pull ↓** do it by hand.
6. (Optional) Turn on **Settings → Add bookings to Google Calendar**. Only events Voyage created are changed or removed.
7. Keep **Save attachments to Google Drive** on to upload booking photos and PDFs to *Google Drive → Voyage → trip name*. The files stay private to your account.

The sheet gets readable **Trips / Itinerary / Expenses / Payments / To-do / Packing / Bookings / Essentials** tabs, plus a hidden `_voyage` tab that holds the full data.

**Already deployed the old `Code.gs`?** Paste the new version, then **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**, and approve the new Google Drive and Google Calendar permissions. The URL stays the same.

Photos are stored on each device, so another phone shows them as links to Drive instead. Backups don't include photos.

> Without sign-in, anyone who has the URL can read and overwrite your planner data, so keep it private, or turn on sign-in below.

### Sign-in with Google (members only)
Works like a business app: only people on your **Members** list can open the planner. Each device keeps its own copy, so it works offline, and changes wait until the device is back online.
1. [Google Cloud console](https://console.cloud.google.com/apis/credentials) → **Create credentials → OAuth client ID → Web application**. Under **Authorised JavaScript origins** add your app's address (e.g. `https://<you>.github.io`). Copy the **Client ID**.
2. Put it in `CLIENT_ID` at the top of `Code.gs`, then **Deploy → Manage deployments → ✏️ Edit → New version → Deploy** (approve the new permission).
3. Open the Sheet: a **Members** tab now has your email. Add one Google email per row. Delete a row to lock that person out.
4. (Optional) Set `SERVER` near the top of `index.html` to your `/exec` URL. Then every device uses your server and asks for sign-in, with no URL to paste.

A device signs in once (online). After that it opens offline. A device stays signed in for a year. If it ever asks again, a member who signed in before is signed back in automatically. **Settings → Sign out** locks the device and keeps its trips.
