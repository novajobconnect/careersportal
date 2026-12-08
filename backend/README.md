# Nova Job Connect — Accommodation API

This is a separate Node.js API for the GitHub Pages website. It does not store secrets in the frontend.

## Current API

- `GET /health` — service health check.
- `POST /api/providers` — public provider registration; new listings are pending review.
- `POST /api/admin/login` — admin sign-in; returns a 2-hour bearer token.
- `GET /api/admin/providers` — list provider applications.
- `PATCH /api/admin/providers/:id/status` — approve, reject or suspend a provider.
- `POST /api/admin/referrals` — create a referral for an approved provider.
- `PATCH /api/admin/referrals/:id/status` — track an enquiry/viewing/placement/cancellation. Setting a referral to placed creates its R300 invoice.
- `GET /api/admin/invoices` — list placement invoices.
- `PATCH /api/admin/invoices/:id/verify-payment` — record that an EFT has been checked against the bank account.

## Deploy on Render

1. Create a PostgreSQL database in Render.
2. Create a Web Service from this repository and set **Root Directory** to `backend`.
3. Build command: `npm install`; Start command: `npm start`.
4. Add the environment variables from `.env.example` in Render. Set `DATABASE_URL` to the Render database's internal URL and `DATABASE_SSL=false` for the internal connection unless Render instructs otherwise.
5. Generate a long random `JWT_SECRET`.
6. Generate the admin password hash locally with:
   `node -e "const b=require('bcryptjs'); console.log(b.hashSync(process.argv[1],12))" "YOUR-STRONG-PASSWORD"`
   Put only the resulting hash in `ADMIN_PASSWORD_HASH`. Do not commit passwords, hashes or database credentials.
7. Apply `schema.sql` once to the database using Render's database shell or a trusted PostgreSQL client.
8. Set `ALLOWED_ORIGINS` to the exact live website origin(s).

## Important launch limitations

- This first backend stage stores provider registrations, referrals and R300 invoices.
- Payment verification is an admin action after checking cleared funds in the bank account.
- Secure proof-of-payment file upload, automated invoice PDF/email, provider accounts, student-facing live search, and the visual admin dashboard are not included yet.
- Do not accept or store card/bank login details. Do not mark an EFT paid based only on a screenshot; verify cleared funds in the bank account.
- Do not collect student information without a clear privacy notice, lawful basis, access controls and retention policy. Restrict student contact details to staff who need them.
