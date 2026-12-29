# Future public request portal

## Authority and network

The GS65 will be authoritative for private projects, inventory, purchase records, files, print jobs and the operational copy of accepted requests. A cloud inbox owns an immutable incoming request until it is durably ingested. A separate, allowlisted status projection may flow back. The local owner does not use the cloud portal as a workspace mirror.

A later friend frontend may use a free static host such as GitHub Pages. Auth and a private request inbox could use Supabase. The GS65 would pull over outbound HTTPS, so the friend flow can work behind CGNAT and when the GS65 is offline. No Tailscale client is required for requesters. Hosting alternatives such as Render, Railway, Floot or Vercel are outside the MVP. The local app has no runtime cloud dependency.

## Protocol

1. The cloud binds a submission UUID to the authenticated requester and issues server time. The payload includes model reference, quantity, material, colour, optional deadline and requirements. A private staging record holds attachment IDs, sizes and SHA-256 values. File quotas and retention are enforced server-side.
2. A narrowly scoped worker lists pending submissions, verifies the envelope and claims the request with a bounded lease. During staging it streams at most the agreed size per file, verifies length and digest, and leaves unverified requests unacknowledged. A v1 fixture currently exercises the envelope ID, source timestamp and attachment fields.
3. Commit the request, attachment references and receipt fingerprint in SQLite before acknowledging. Use a unique cloud-source ID and check the fingerprint on retry. Retries must not create a print job. The local owner still decides if a job is approved.
4. Acknowledge receipt idempotently using the cloud UUID and accepted fingerprint. If the acknowledgement fails, retry using the existing receipt. Publish only the request’s state, permitted quote, message and update version through a durable status outbox. Accept only versions newer than the last applied version and bind acknowledgements to an account.
5. Delete cloud bytes after confirmed transfer and the retention period. Never time out a record silently. Show paused, full or unavailable staging before telling the friend a request was accepted. Provide an approved manual option for oversized models, such as a shared model URL with an agreed access policy.

The local protocol fixtures exercise outage, attachment integrity, preserved submission time and lost acknowledgements. There is no live worker or cloud schema. Follow-up qualification requires real RLS policies, separate identities, private object permissions, idempotent claims, versioned outbox retries, abuse limits and free-tier availability tests against an approved test project. [Supabase production security checklist](https://supabase.com/docs/guides/security/production-checklist)

## Authentication preparation

MakerHub will keep its local owner credentials and separate the hosted requester identity from local workspace access. A future approved Supabase test project should map each verified Auth subject to a requester identity and bind it to an invitation or explicit workspace membership. Never accept a requested role from a sign-up form or a provider profile.

Notionary's login component, provider-readiness API and callback/recovery routes were inspected read-only. Useful patterns include separate sign-in, sign-up and recovery modes, neutral verification feedback, exact callback routing and hiding a provider unless server configuration and hosted readiness both allow it. MakerHub will use compatible patterns in its own interface. Local access must continue if hosted provider discovery fails.

The future portal needs sign-up, email verification, password sign-in and recovery, a gated Continue with Google action, profile and membership invitations. Apple can remain an optional provider only when an approved account and configuration are available. Verify callback allowlists, token exchange, email recovery, restricted requester defaults, invitation replay and owner access during hosted outages in a test environment before making any listener public.
