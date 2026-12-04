# Swiss Dental Clinic — Production Readiness Checklist

This checklist is for the clinic owner and the person responsible for deployment. It separates code changes from checks that require access to the live hosting accounts or the clinic database.

## 1. Application security

- [ ] Confirm that every administrator API action requires a valid administrator session.
- [ ] Confirm that public users can only register/request an appointment and check available times.
- [ ] Confirm that public appointment requests use a signed, short-lived booking token and never receive a patient database ID.
- [ ] Confirm that returning patients can continue booking without exposing their existing patient record.
- [ ] Confirm that login, logout, session refresh, and expired-session behavior work on the deployed Vercel and Render domains.
- [ ] Confirm that the production frontend origin is the only allowed browser origin.
- [ ] Confirm that the production secret key is long, random, private, and different from test/local values.
- [ ] Confirm that HTTPS is enabled on both deployed services.
- [ ] Confirm that administrator passwords are stored as password hashes, never plain text.
- [ ] Confirm that access to administrator accounts is limited to authorized clinic staff.

## 2. Hosting environment

Set these values in the Render backend environment. Do not commit real values to GitHub.

- SECRET_KEY: long random production-only secret
- DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD: Aiven MySQL connection details
- EMAIL_USERNAME, EMAIL_PASSWORD: clinic Gmail address and Gmail app password
- FRONTEND_ORIGINS: exact deployed Vercel origin, without a trailing slash; include another origin only if the clinic deliberately uses it
- PROXY_FIX_X_FOR: set to the trusted Render proxy count used by the deployment (normally 1 when the service is behind one proxy)
- RATELIMIT_STORAGE_URI: a shared Redis URL if multiple backend workers need shared rate-limit counters; otherwise the current in-memory fallback is per process and resets when a process restarts

After changing environment variables, restart/redeploy the backend and check Render logs for configuration or database connection errors.

## 3. Appointment and patient workflow

Test using a staging database and test patient details first.

- [ ] New patient can submit an appointment request.
- [ ] Returning patient can submit an appointment request without receiving another patient's details.
- [ ] Public request stays Pending until clinic staff confirms it.
- [ ] Public user cannot create a Confirmed appointment or submit a raw patient ID to book.
- [ ] Clinic staff can create a Confirmed walk-in appointment.
- [ ] Two browser sessions cannot successfully book the same slot.
- [ ] Declined appointments release the slot according to the clinic's policy.
- [ ] Refreshing the administrator page preserves a valid session.
- [ ] Expired or logged-out sessions cannot read or change patient, appointment, dental, payment, signature, notification, or report data.
- [ ] Reason for visit supports the listed choices and the custom Others value.
- [ ] Height is stored and displayed as the patient's entered text; do not calculate or convert it.
- [ ] Birthdates display consistently in the agreed day/month/year format.
- [ ] Patient search, pagination, appointment filters, and empty lists work.

## 4. Dental records and financial workflows

- [ ] Create, update, and view a tooth record using valid FDI tooth numbers.
- [ ] Verify that treatment descriptions and notes are saved exactly as intended.
- [ ] Verify that patient signatures are required where the clinic workflow requires them.
- [ ] Verify that waiver status is saved and shown correctly.
- [ ] Verify that balances, payments, estimated treatment costs, and required payments match a manual calculation using test data.
- [ ] Verify that payment notifications and daily/monthly reports agree with the underlying test records.
- [ ] Verify that email confirmation, reminder, and decline messages go to the intended patient and refer to the correct appointment.
- [ ] Verify that failed email delivery is reported clearly and does not silently mark a message as sent.

Do not migrate existing money columns from floating-point to decimal until the current values have been exported, reconciled, and a tested migration and rollback plan have been approved.

## 5. Database safety and recovery

- [ ] Confirm that Aiven automatic backups are enabled.
- [ ] Record backup frequency and retention period.
- [ ] Make a backup before any schema or index change.
- [ ] Restore a backup into a separate test database and verify patients, appointments, dental records, payments, balances, and signatures.
- [ ] Confirm the clinic's patient-record retention and deletion policy.
- [ ] Review the read-only checks in backend/sql/database_integrity_checks.sql against the actual Aiven table names before running them.
- [ ] Review any index-application SQL before executing it. Never apply it blindly to the live database.
- [ ] Establish a repeatable, tracked database migration process before future schema changes.

The booking endpoint now uses MySQL named locks for each date/time slot, so requests handled by separate Render workers are serialized before the application checks and creates an appointment. SQLite-based automated tests verify the lock helper's success and timeout handling, but they do not prove behavior against Aiven MySQL. Before production, run a staging test that submits simultaneous requests for the same slot from separate clients and confirms exactly one succeeds. Do not add a simplistic unique constraint on date/time without accounting for declined or cancelled appointments.

## 6. Release and monitoring

- [ ] GitHub quality checks pass for backend tests, Python syntax, frontend lint, and frontend production build.
- [ ] Deploy the reviewed changes to a staging environment first.
- [ ] Run the workflow checks with a staging database, staging Gmail configuration, and test accounts.
- [ ] Confirm the production Vercel URL and Render backend URL in the hosting settings.
- [ ] Check Render logs and Vercel deployment logs after deployment.
- [ ] Confirm the clinic has a named person responsible for administrator accounts, backups, and incident reporting.
- [ ] Give clinic staff a short walkthrough and obtain their approval before daily use.

## Current limitations

Passing automated tests does not prove the system is ready for real patient data. Live database restore, real email delivery, browser-based end-to-end tests, simultaneous booking tests, and clinic acceptance must be completed separately. This checklist does not claim that those actions have already happened.
