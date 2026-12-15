# Manor Guardians Concierge

Manor Guardians Concierge is a website and private client portal for a home and pet care service in Pretoria East, South Africa. Visitors can explore services, estimate stay costs in South African rand, and request a consultation. The confirmation provides a booking reference and a private portal link.

Clients can use the portal to submit onboarding details, view daily stay updates, and review incidental expenses. The team can sign in to post updates and record incidentals with receipts. The Worker integrates with Paystack for invoicing and payment updates.

## Tech stack

- React, TypeScript, Vite, and Tailwind CSS for the frontend
- Cloudflare Workers for the API and production static assets
- Cloudflare D1 for client, stay, and payment records
- Cloudflare R2 for stay photos and receipts

## Local development

Use Node.js 22 or newer and npm. From the project directory, install dependencies, create the local Worker configuration, and apply the database migration.

```sh
npm ci
cp -n .dev.vars.example .dev.vars
npx wrangler d1 migrations apply manor-guardians-db --local
```

Set your own `ADMIN_PASSWORD` and a random `JWT_SECRET` of at least 32 characters in `.dev.vars` to use the team login. To override the public WhatsApp contact number, set `VITE_WHATSAPP_BUSINESS_NUMBER` in `.env.local` using the international number with digits only. Both local configuration files are ignored by Git.

Start the Worker and frontend in separate terminals.

```sh
npm run dev:worker
```

```sh
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Vite forwards `/api` requests to Wrangler on port 8787. Visit [the API health endpoint](http://localhost:3000/api/health) and look for `{"status":"ok"}` to confirm the proxy reaches the Worker. To exercise the database and portal, submit a consultation with test details and open the private link from the confirmation.

## Configuration

| Variable | Where to set it | Purpose |
| --- | --- | --- |
| `VITE_WHATSAPP_BUSINESS_NUMBER` | Vite environment | Public number used in WhatsApp contact links. The app has a default. |
| `ADMIN_PASSWORD` | Worker secret | Team login password. |
| `JWT_SECRET` | Worker secret | Signs team session tokens. Use at least 32 characters. |
| `PAYSTACK_SECRET_KEY` | Worker secret | Enables Paystack invoicing and verifies payment webhooks. Use a Paystack test key for local development. |
| `WEBHOOK_VERIFY_TOKEN` | Worker secret | Verifies the WhatsApp webhook subscription. |
| `META_APP_SECRET` | Worker secret | Verifies signatures on incoming WhatsApp webhook requests. |

Use `.dev.vars` for local Worker secrets and `npx wrangler secret put SECRET_NAME` for production secrets. Vite embeds `VITE_*` values in the browser bundle, so keep credentials in the Worker configuration.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite dev server on port 3000. |
| `npm run dev:worker` | Start the local Worker on port 8787. |
| `npm run lint` | Run TypeScript checks. |
| `npm run build` | Build the frontend into `dist/`. |
| `npm run preview` | Preview the built frontend with Vite. Use the Worker to test API flows. |
| `npm run deploy` | Build and deploy the Worker and frontend with Wrangler. |

## Deployment

Authenticate Wrangler with `npx wrangler login`. Check that the D1 database and R2 bucket in [`wrangler.jsonc`](wrangler.jsonc) belong to the target Cloudflare account. For a new account, provision the resources there and update the database ID and resource names in that file.

Set the production Worker secrets for the features you use, then apply the remote D1 migrations and deploy.

```sh
npx wrangler d1 migrations apply manor-guardians-db --remote
npm run deploy
```

If you enable provider webhooks, configure Paystack to send events to `/api/webhooks/paystack` and Meta to use `/api/webhooks/whatsapp` on the deployed domain.

## Enter an approved check-in booking manually

After applying the migrations to the target database, prepare a private JSON file outside the repository. Supply a unique reference for each stay and enter all amounts in cents. The dates are inclusive and use `YYYY-MM-DD`.

```json
{
  "client": {"name": "Example Client", "address": "Example Residence", "whatsapp": "27000000000"},
  "serviceNotes": "Twice-daily check-ins, morning and evening",
  "pets": ["Dog"],
  "stays": [
    {
      "reference": "PE-2027-9000",
      "start": "2027-01-20",
      "end": "2027-01-21",
      "subtotalCents": 200000,
      "totalCents": 180000,
      "depositCents": 90000,
      "pricingNotes": "Includes the second-visit levy"
    }
  ],
  "paymentSchedule": [
    {"due": "2027-01-10", "amountCents": 90000},
    {"due": "2027-01-20", "amountCents": 45000},
    {"due": "2027-01-21", "amountCents": 45000}
  ]
}
```

```sh
node scripts/seed-booking.mjs --local /path/to/private/booking.json http://localhost:3000
node scripts/seed-booking.mjs --remote /path/to/private/booking.json https://your-portal.example
```

The script prints one private portal link for the booking using the first stay’s reference. The client can use it to complete one shared onboarding form and switch between stay windows. Keep the input and the adjacent `*.tokens.json` file private. Use the same input, stay order, and token file on retry so the link continues to work. D1 stores only the token hashes. The 50/25/25 schedule is stored in the stay notes for the team. This workflow records an approved meet-and-greet and creates no invoices or payment events.

## Project layout

| Path | Contents |
| --- | --- |
| [`src/components/`](src/components/) | Public website, quote form, and client portal views. |
| [`src/data/`](src/data/) | Service descriptions and pricing rules. |
| [`src/services/`](src/services/) | Quote calculation, API clients, and team authentication. |
| [`src/worker.ts`](src/worker.ts) | API routes, database operations, media access, and webhooks. |
| [`migrations/`](migrations/) | D1 schema migrations. |
| [`public/`](public/) | Static images and other public assets. |
