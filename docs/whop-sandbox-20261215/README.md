# Whop Sandbox

The [administrator page](https://inguardy.com/admin/payments/whop-sandbox) is under Payments. Its handlers require the current database-backed admin role or configured admin email. Mutations also require a matching Origin. The sandbox API uses a fixed host, manual server-side plan mapping and no HTTP redirects. Never supply live credentials to the sandbox.

## Server configuration

Set the following in the private environment of the web service. The release uses a separate root-only file at `/etc/inguardy/whop-sandbox.env`. Keep the existing Whop service, timer and environment intact.

```dotenv
WHOP_SANDBOX_ENABLED=true
WHOP_SANDBOX_API_KEY=
WHOP_SANDBOX_COMPANY_ID=
WHOP_SANDBOX_WEBHOOK_SECRET=
```

The company must own the two products and eight one-time variants in `src/server/payments/whop-sandbox/catalog.json`. Whop plan IDs are specific to the Sandbox account. Test connection checks the payments API and reads each variant at `https://sandbox-api.whop.com/api/v1`. The key must allow creation of checkout configurations, including the `checkout_configuration:create` scope. A changed site price blocks checkout for a mismatched variant until an administrator updates that Sandbox variant or provisions a new one and updates the mapping.

Configure the Sandbox webhook for `POST https://inguardy.com/api/webhooks/whop/sandbox`. Subscribe to `payment.succeeded`, `payment.failed` and `refund.created`. The handler also accepts `refund.updated` to confirm delayed refunds. Use the signing secret for that endpoint. The account does not need webhook administration privileges for delivery.

## Testing

1. Open the admin page and select **Test connection**. Check that all eight plans pass. Choose the tier and duration and select **Create test checkout**.
2. Follow **Open Whop Sandbox**. Verify the host is `sandbox.whop.com` and the description reads **SANDBOX — NO REAL MONEY**. Use only the [official Whop test cards](https://whop.com/blog/whop-sandbox/).
3. Check the delivery and receipt tables. A return URL has no activation logic. An authenticated delivery must match an issued checkout session and a fresh receipt retrieved from Whop. A second payment from the same Sandbox buyer for the same tier extends the term. Expiry uses exact 24-hour UTC days. A full refund revokes only the matching simulation.
4. Receipt verification errors return HTTP 503 so Whop can retry. Successful deliveries are recorded once. The diagnostics table retains the most recent rejection without retaining raw requests, card data, email or credentials.

Run `node --import tsx --test scripts/whop-sandbox.test.ts` with Node.js 22.13 or later on the Node 22 branch, or Node 24. These tests use in-memory SQLite, ephemeral signing keys and mocked Whop HTTP responses. The deployment runtime provides the built-in SQLite module. Treat its experimental warning separately from test failures.

## Storage and rollback

The single-host deployment keeps a private, persistent database at `.runtime/whop-sandbox-data/<sandbox-company>.sqlite` below the application root, outside Next.js build directories. The server user must be able to write there. Keep the directory out of public files and source archives. Back up SQLite with its online backup API or `.backup` before any future schema change. Multi-host deployment would require a shared transactional store.

The feature has no migration in the main PostgreSQL database. The only site business data it reads are active plan prices and the identity of the requesting administrator. Simulation records have no links to customer accounts, access, credits, notices or accounting. Disable only `WHOP_SANDBOX_ENABLED` to stop the sandbox handlers. Use a rolling web restart like the release procedure. Preserve the database for audit.

The accompanying activation and verification scripts record this release's paths and preconditions. They are specific to the previous Premium build. Deployment uses the live source as its baseline, a private backup, an isolated preview database and a second web process during the nginx switch.
