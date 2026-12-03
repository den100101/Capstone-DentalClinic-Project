# Project audit: improvements and fixes

December 2026 · branch `fix/project-audit-improvements`

This document records a review of the whole Swiss Dental Clinic project: the
Flask API (`backend/`), the React app (`frontend/`), the repository setup and
the pull requests that are still open. It lists what was fixed in this branch,
what is still open, and what to check when deploying.

## Summary

- **Reviewed:** every backend and frontend source file, the open pull
  requests, and how they relate to `main`.
- **Fixed in this branch:** 24 backend and 21 frontend problems, listed in
  [section 2](#2-fixed-in-this-branch), with a new automated backend test
  suite (34 tests) that covers each backend fix.
- **Biggest remaining risk:** the admin API has no authentication. That fix
  already exists in open draft PR #1, which needs to be updated before it can
  be merged ([section 1](#1-most-important-the-admin-api-is-not-protected)).
- **Not verified here:** the frontend was not built or run, because Node.js
  is not installed on the machine used for this review. Frontend changes were
  checked with a JavaScript parser, an import check and code review only
  (see [section 6](#6-verification-status)).

Severity used below:

| Severity | Meaning |
| --- | --- |
| High | Patient data exposed or lost, or a feature that does not work |
| Medium | Wrong result in some cases, or a confusing error for the user |
| Low | Maintainability, consistency or clean-up |

## 1. Most important: the admin API is not protected

**Severity: High. Not changed in this branch; see PR #1.**

Logging in stores `user_id` in the Flask session, and `/check_session` reads
it, but **no other API route checks it**. Anyone who knows the backend URL can,
without logging in:

- read every patient's name, email, birthdate, address, phone number, weight
  and height (`GET /get_patients`, `/search_patients`, `/get_daily_report`);
- delete patients, appointments, tooth records and notifications;
- change balances and payment amounts;
- make the clinic's Gmail account send confirmation, decline and reminder
  emails to any patient.

The admin pages in React check the session before showing themselves, but
that only hides the pages; the API behind them stays open. In addition, CORS
is configured as `CORS(app, supports_credentials=True)` with no origin list,
which makes Flask-CORS accept credentialed requests from any website.

**Open draft PR #1 ("Harden Swiss Dental Clinic API authentication")** already
fixes this: it checks the session before every non-public route, limits CORS
to the frontend's origin, requires `SECRET_KEY`, sets secure session cookies,
and replaces patient IDs in public booking with signed booking tokens.

PR #1 is 18 commits behind `main` and **no longer merges cleanly** (conflicts
in `backend/main.py`, `frontend/src/appointment.jsx` and
`frontend/src/components/walkin.jsx`; after this branch, also
`frontend/src/components/patientAppointments.jsx`). Recommended order:

1. Merge this branch.
2. Rebase PR #1 onto `main` and resolve the conflicts. Keep PR #1's booking
   token changes and this branch's validation in `/new_patients` and
   `/new_appointment`, including the confirmed walk-ins (B24).
3. Test login, logout and every admin page against the deployed frontend and
   backend. If they are on different domains, the session cookie must be
   `SameSite=None; Secure` (PR #1 sets this when `FLASK_ENV=production` or on
   Render) and every admin `fetch` must send `credentials: "include"`.

## 2. Fixed in this branch

### Backend (`backend/`)

| # | Severity | Problem | Fix |
| --- | --- | --- | --- |
| B1 | High | **The waiver checkbox in Patient Records never saved.** `/update_patient_waiver` set `patient.waiver_signed`, but the `patients` table had no such column, so the value was dropped and the box was unchecked again after a reload. | Added `Patient.waiver_signed` (boolean, default false), included it in the patient JSON, and only accept a real `true`/`false`. |
| B2 | High | **New columns never reached the production database.** `payment.appointment_id` was added by a function that only ran with `python main.py`, never under gunicorn. | New `backend/schema.py` creates missing tables and adds missing columns. It runs when the app starts (also under gunicorn) and from `create_tables.py`, and is safe to run repeatedly. |
| B3 | High | **The reminder email button always showed an error.** `/send_reminder_mail` replied with plain text, so the page's `response.json()` failed even though the email was sent. | All three email routes now reply with JSON. |
| B4 | Medium | **Confirmation and decline emails could describe the wrong visit.** They used the patient's newest appointment, not the one the admin clicked. | The routes accept `appointment_id` (the frontend now sends it), check that the appointment belongs to the patient, and fall back to the newest appointment only when no ID is sent. |
| B5 | Medium | Email routes crashed with a 500 error page when the patient did not exist or Gmail rejected the message. | They return JSON 404 or 502 with a readable message, and log the cause. |
| B6 | Medium | Email text was indented by four spaces on every line, and showed times as `09:00:00`. | Bodies are dedented and show dates as "January 15, 2027" and times as "09:00 AM". |
| B7 | High | **The public registration endpoint revealed patients' details.** Submitting an existing patient's name and phone number returned that patient's full record (email, birthdate, address, weight, height). | For an existing patient it now returns only `id` and `name`, which is all the booking forms use. |
| B8 | Medium | Registering with the same name, birthdate and email but a new phone number failed with a 500 error (unique constraint `uq_patient_identity`). | That case is treated as the existing patient. |
| B9 | Medium | The public endpoints accepted values that MySQL then rejected with a 500 error, such as a non-numeric age, `NaN` weight, text longer than the column, or a malformed email. | Added checks with clear 400 messages: text lengths, email format, age 0–130, weight and height ranges, and no future birthdates. |
| B10 | Medium | `/new_appointment` accepted past dates and any time, such as `03:00` or `09:30`. Only the forms prevented this. | The API also rejects past dates (clinic time) and times outside the 09:00–19:00 hourly slots, and checks that `patient_id` is a number. |
| B11 | High | **Deleting an appointment from the lists could fail or erase a dental chart.** After deleting an appointment, the lists also call `/delete_patients`. For a patient with other appointments, payments or a balance row the database rejected it (500). For a patient whose only other records were dental-chart entries, it deleted the patient **and the whole chart** (cascade). | Patients who have any other appointments, payments, dental records, a balance or a signature are kept; the route answers 409 and the list says the appointment was deleted and the patient kept. Only patients with no other records are deleted. |
| B12 | Medium | "Today" and "this month" used the server's clock. Hosting servers usually run in UTC, eight hours behind the clinic. | Today's appointments and monthly revenue now use clinic time (UTC+8), the same rule the daily report already used. |
| B13 | Medium | Balance and cost updates accepted `NaN`/`Infinity` (a database error) and unknown patient IDs (a foreign-key error). | Shared `parse_amount()` rejects them with 400 or 404 and rounds amounts to centavos. |
| B14 | Medium | `/add_tooth_record` replied **200 OK** when saving failed, so the modal treated a failed save as saved. Missing fields returned 404. Both tooth routes sent raw exception text to the browser. | Real status codes (400, 500), readable messages, no exception text, and tooth numbers checked against the FDI numbers on the chart. |
| B15 | Low | Login said "Invalid username" or "Invalid password", which tells an attacker which usernames exist. | One message: "Invalid username or password". The session is also cleared before logging in. |
| B16 | Medium | Errors such as 404, 405, 429 (rate limit) and 500 were HTML pages, so `response.json()` failed and users saw "Something went wrong" instead of the reason (e.g. too many login attempts). | All HTTP errors are returned as JSON with a `message`. |
| B17 | Medium | Behind a reverse proxy (Render), all visitors share one rate-limit bucket, so 50 failed logins from anyone block the admin for the day. | Optional `PROXY_FIX_X_FOR` setting (set it to `1` on Render) so limits apply per visitor. Off by default, so nothing changes until it is set. |
| B18 | Low | `/get_patients` and `/get_confirmed_appointments` returned 404 for an empty list, which the pages showed as an error. | Empty lists return 200, like the pending and declined lists. |
| B19 | Low | `/get_taken_times/<date>` passed any text straight into the query. | Invalid dates return 400. |
| B20 | Low | `Query.get()` is deprecated in SQLAlchemy 2.x, and `__import__("math")` was used inline. | Replaced with `db.session.get()` and a normal import. |
| B21 | High | **The notification bell was always empty.** The `/get_notifications` route was deleted by mistake in the "revenue chart integration" commit, so the bell's request failed every 30 seconds and no notification was ever shown. | Restored: the newest 50 notifications, newest first, with the total and unread counts. |
| B22 | Low | A signed and paid visit created a notification of type `appointment`, so the bell titled it "New Appointment Request". | It is now type `payment`. |
| B23 | Medium | `/get_monthly_revenue` returned only the current month, so the dashboard's 12-month chart showed ₱0 for every other month. | It also returns `revenue_by_month` (January to December of the clinic's current year) and `year`. `monthly_revenue` is unchanged. |
| B24 | Medium | Walk-in appointments booked by the admin were stored as Pending, like online requests, so each walk-in had to be confirmed again in Pending Appointments, which also emailed the patient. Walk-ins should be confirmed at once (decided during this review). | `/new_appointment` stores a request that asks for `status: "Confirmed"` as Confirmed when it comes with a logged-in admin session, and adds no "New Appointment Request" notification for it. Without an admin session that request gets 401, so the public booking form can still only create Pending requests. The walk-in form now sends `Confirmed`. |

### Frontend (`frontend/`)

Admin pages:

| # | Severity | Problem | Fix |
| --- | --- | --- | --- |
| F1 | High | **Deleting from Pending Appointments looked like it failed.** The handler called `setAppointments`, which does not exist in that component. The server deleted the appointment, but the row stayed on screen with "Something went wrong." | The four appointment tables (All, Pending, Confirmed, Declined) now share one set of actions in `src/utils/api.js`, so they confirm, decline, delete and email the same way. |
| F2 | High | **"Delete Appointment" in Confirmed Appointments did nothing.** The button had no click handler. | Wired to the shared delete action. |
| F3 | Medium | Confirmation and decline emails did not say which appointment they were about, so the backend described the patient's newest appointment. | The tables send `appointment_id` (see B4). |
| F4 | Medium | The tables' message box preferred an old email result over a new message, so after one email every later error still said "Email sent successfully". In All and Declined Appointments a failed load never opened the message box, so it looked like an empty table. | One message per action; the result of the last action is the one shown, and a failed load says so. |
| F5 | Medium | Deleting asked for no confirmation, buttons could be clicked twice while a request ran, and a patient with other records produced an error after the appointment was already deleted. | A confirmation names the patient, date and time. Each row's buttons are disabled while its own action runs, and other rows stay usable. A kept patient is reported as such (see B11), and a problem with the patient record no longer hides that the appointment was deleted. If the appointment was already confirmed, declined or deleted elsewhere (for example in another tab), the list is brought up to date. |
| F6 | Low | Paging showed "Page 1 of 0" for an empty table with Next enabled, and after deleting the last row of the last page the table stayed on an empty page. | Shared `usePagination` hook and `Pagination` component: at least one page, and the page is kept in range. |
| F7 | High | **The dashboard's monthly report showed "₱NaN".** It was given the whole 12-month array instead of this month's number. | The dashboard keeps this month's revenue as a number and passes that. |
| F8 | Medium | The revenue chart's y-axis stopped at ₱50,000, cutting off better months, and every month except the current one was ₱0 (see B23). The chart also fetched the same data a second time. | The chart shows all twelve months from `revenue_by_month`, starts at ₱50k but grows when needed, and gets its data from the dashboard. |
| F9 | Medium | The dashboard did not handle a failed load of today's or pending appointments. With an error reply in JSON (which B16 makes every error, for example a rate limit) it would have crashed on `undefined.length`. | Errors are handled and the lists fall back to empty. |
| F10 | High | **The notification bell** (with B21): every item was titled "New Appointment Request", times were shown 8 hours off, and "Delete all" deleted everything without asking. | Title by type ("Payment Received" opens Patients), times read as UTC, a confirmation before deleting all, and the server's total count. |
| F11 | High | **Patient Records: a new patient's next appointment could never be saved.** The save required a "next balance", but the form has no field for it, so it was empty for every patient without a saved balance. | The saved next balance is sent, or 0 when there is none. |
| F12 | Medium | Payment dates in Patient Records were read as local time although the server sends UTC, so a payment made before 8 AM (clinic time) showed the previous day. | `parseServerTimestamp()` in `src/utils/dates.js` reads them as UTC. Notifications use it too. |
| F13 | Medium | **The dental chart's lower row was mirrored.** Teeth 31–38 were drawn under 18–11, so the lower jaw did not match the upper jaw or the mouth. | The lower row shows 48–41 then 31–38, as in the standard FDI chart. A failed delete now says so instead of failing silently. |
| F14 | Medium | Tapping the signature pad without drawing counted as a signature, so a blank signature could complete a visit. | Only a drawn line counts. |
| F15 | Low | Clearing the date on the Daily Report while it was loading left it loading forever. | Loading is switched off when the date is cleared. |
| F16 | Medium | Patient search listed a patient once per appointment, had no error handling (on the Appointments page, an error reply in JSON, which B16 makes every error, would have crashed the page), and could show results for an older search. | One row per patient. A failed search closes the list instead of saying that no patient matches. Replies to older searches, or that arrive after a patient was picked, are ignored. |
| F17 | Low | Login had no error handling (a network error did nothing), could be submitted twice, and the labels were not linked to their fields. | Readable errors, the button is disabled while logging in, and labels, `id`s and `autocomplete` are set. |

Public pages:

| # | Severity | Problem | Fix |
| --- | --- | --- | --- |
| F18 | Medium | **Printing any page other than the two reports gave a blank page.** The reports' print styles hide everything else on the page, and Vite bundles every stylesheet into the whole site. | Those rules only apply while a report is on the page (`:has()`). Browsers without `:has()` (Firefox before 121, Safari before 15.4) ignore them, so there a report prints with the rest of the page around it. |
| F19 | Medium | Opening `/admin` while logged in briefly showed the 401 page while the session was checked, and a failed check threw an unhandled error. Unknown URLs showed an empty page. | The admin route waits for the check, errors count as logged out, and a 404 page was added. The 401 and 404 pages link back home. |
| F20 | Low | The booking and walk-in forms each had their own copy of the date helpers and time slots, logged form data to the console, and allowed text longer than the database columns. The booking form kept its data after a successful request and rejected a weight or height with two decimals (such as 5.25), and the walk-in form typed weight and height as free text and could show booked times for a date the admin had already changed. | Shared `src/utils/dates.js`, no logging, `maxLength` and number limits that match the backend, the booking form is cleared after success, and weight and height are numbers with any number of decimals. Also: typos on the home and services pages ("Compassionate", "aesthetic", "General Dentistry", "Orthodontics", an empty heading), the favicon type, a page description for search engines, and an image path. |
| F21 | Low | The dentist's name was spelled "Borraz" on the Dashboard, the generated report, the credentials page and one line of the Article page, but "Borras" everywhere else, including the clinic's email address. | "Borras" everywhere (decided during this review), and "Dr." is followed by a space throughout. |

### Repository

| # | Severity | Problem | Fix |
| --- | --- | --- | --- |
| R1 | Medium | There were no automated tests. | `backend/tests/` runs every backend fix against in-memory SQLite, with no MySQL, `.env`, network or email needed. `backend/requirements-dev.txt` adds pytest. |
| R2 | Low | Test runs would leave `.pytest_cache/` folders to commit. | Added to `.gitignore`. |
| R3 | Low | The environment variables the app needs were only discoverable by reading the code. | `backend/.env.example` and `frontend/.env.example` list them, with what each is for. |

## 3. Already covered by open pull requests

| PR | What it does | Status |
| --- | --- | --- |
| #1 Harden API authentication (draft) | Session check on admin routes, CORS origin list, required `SECRET_KEY`, secure cookies, signed booking tokens. See [section 1](#1-most-important-the-admin-api-is-not-protected). | 18 commits behind `main`; conflicts with `main` and with this branch. Needs a rebase and testing. |
| #4 Improve Aiven MySQL query performance (draft) | Connection pool with pre-ping and recycling, indexes, and loading patients with appointments in one query (fewer `SELECT`s). | Merges cleanly into `main`. With this branch it has two small conflicts in `backend/main.py`: the import lines, and `get_taken_times`, where both changed the query. |

This branch deliberately does not change `backend/config.py`, which PR #1
rewrites, or the query loading and indexes that PR #4 changes.

## 4. Still open: recommended next steps

In order of importance:

1. **Protect the admin API** (High): update and merge PR #1, as described
   in [section 1](#1-most-important-the-admin-api-is-not-protected).
2. **Build, lint and click through the frontend** (High): see
   [section 6](#6-verification-status). This branch changes many frontend
   files that could not be run here.
3. **Add CI** (Medium): a GitHub Actions workflow that runs the backend
   tests, `npm run lint` and `npm run build` on every pull request, so
   problems like the deleted notification route (B21) or the undefined
   `setAppointments` (F1) are caught before merging.
4. **Search patients, not appointments** (Low): the admin search uses
   `/search_patients`, which searches appointments, so a patient without
   appointments cannot be found and matches are filtered by name rather
   than by patient.
5. **Use timezone-aware timestamps** (Low): `models.py` uses
   `datetime.utcnow`, which Python 3.12 deprecates, and the API sends UTC
   times without a time zone (the frontend works around this with
   `parseServerTimestamp`). Left unchanged here because PR #4 edits
   `models.py`.
6. **Print page size** (Low): the daily report's `@page { size: A4
   landscape }` still applies when printing any page, because CSS `@page`
   rules cannot be limited with `:has()`. Other pages now print, but in
   landscape.

## 5. Deploying this branch

- **New database column.** On its first start, the backend adds
  `patients.waiver_signed` if it is missing. The database user needs `ALTER`
  permission (Aiven's default `avnadmin` user has it). To add it by hand
  instead, run this after taking a backup (see
  [database-integrity-backup-restore.md](database-integrity-backup-restore.md)):

  ```sql
  ALTER TABLE patients ADD COLUMN waiver_signed BOOLEAN NOT NULL DEFAULT 0;
  ```

- **Optional setting.** On Render, set `PROXY_FIX_X_FOR=1` on the backend
  service so rate limits count each visitor separately. Only set it when the
  app runs behind a proxy; otherwise visitors could fake their address.
- **API changes the frontend in this branch already handles:**
  - `/new_patients` returns only `id` and `name` for an existing patient.
  - `/delete_patients` returns 409 when the patient has any other
    appointments, payments, dental records, a balance or a signature.
  - The email routes always return JSON and accept `appointment_id`.
  - `/new_appointment` rejects past dates and times outside the hourly slots.
  - `/new_appointment` stores a walk-in as Confirmed when the logged-in admin
    sends `status: "Confirmed"`; without an admin session it answers 401.
    Either side can be deployed first: the old backend ignores the status,
    and the old walk-in form sends `Pending`.
  - `/get_notifications` exists again.
  - `/get_monthly_revenue` also returns `revenue_by_month` and `year`. The
    dashboard still works with a backend that doesn't send them yet.
- Deploy the backend and frontend together, so the frontend's new
  `appointment_id` and 409 handling meet the matching backend.

## 6. Verification status

- **Backend:** `python -m pytest` in `backend/` passes all 34 tests (Python
  3.12, Flask 3.1, SQLAlchemy 2.1, SQLite in memory). The tests do not cover
  MySQL-specific behaviour or the real Gmail SMTP server.
- **Frontend:** not built, linted or run, because Node.js is not installed
  on the machine used for this review. What was checked instead:
  - every changed `.js`/`.jsx` file parses (tree-sitter JavaScript/JSX
    grammar);
  - every relative import resolves to a file that exports the imported
    names;
  - the changes were reviewed by reading, including a second, independent
    review of the frontend commit. That review found five smaller problems,
    all fixed in this branch: one lock shared by all table rows (an action
    on a second row re-enabled the first row's buttons), a delete that could
    report a failure after the appointment was gone, a patient search that
    could reopen after a pick or call a failure "No patients found", load
    errors that All and Declined Appointments never showed, and weight and
    height fields that rejected values such as 5.25. The last two were
    already in `main`.

  Before merging, run `npm ci`, `npm run lint` and `npm run build` in
  `frontend/`, then try these on a staging database:
  - book an appointment as a patient (new and returning) and check the form
    clears afterwards;
  - confirm, decline and delete requests in each admin list, including a
    patient who has other appointments;
  - confirm two pending requests quickly, one after the other: each row
    stays disabled until its own request finishes;
  - book a walk-in from Appointments: it should be listed under Confirmed,
    not Pending, with no new "New Appointment Request" in the bell;
  - send a reminder from Confirmed Appointments;
  - check that the notification bell shows new requests and payments;
  - check the dashboard's revenue card, chart and generated monthly report;
  - set the next appointment of a patient who has no balance yet;
  - check that the lower row of the dental chart reads 48–41, then 31–38;
  - tick the waiver box in Patient Records and reload the page;
  - print the daily report, and print any public page (it should not be
    blank);
  - open `/admin` while logged in (no 401 flash) and an unknown URL (404).

## 7. Running the backend tests

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest
```

The tests replace the MySQL connection with an in-memory SQLite database and
capture emails instead of sending them (see `backend/tests/conftest.py`).
