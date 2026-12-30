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

## Requester authentication preparation

The optional requester flow connects to a loopback Supabase development stack and uses its Auth SDK on the MakerHub server. The owner creates an email-bound, single-use invitation in Workspace access and shares the link. Email verification or a configured OAuth flow proves the identity. MakerHub binds the provider URL and verified subject to a local requester account and grants access to the invited workshop. Existing members remain under the workspace owner's role controls. An invite-based account has requester permissions.

The owner signs in with the existing local credentials. An Auth outage only affects authentication through the optional requester flow. Requester sessions use the existing HTTP-only local cookie for up to one hour, capped by the verified provider session's remaining lifetime. MakerHub keeps the verified email and display name. Upstream access and refresh tokens are used in request memory. A completed password reset revokes that requester's MakerHub sessions.

The interface follows patterns inspected read-only in Notionary's login component, provider readiness route and callback and recovery handlers. Google and Apple require an explicit local configuration flag and a matching readiness response from the local Auth service. A cookie binds the OAuth redirect to its initiating browser. After the provider returns, the user chooses Finish signing in. MakerHub checks the current session before creating a requester session.

### Local Supabase test setup

Use a separate local Supabase CLI project with a test database and Mailpit. In its Auth configuration, enable email confirmations and use sign-up and recovery templates containing `{{ .Token }}`. Set `auth.site_url` to MakerHub's exact loopback origin. For an approved OAuth test, allowlist that origin's `/api/requester-auth/callback` URL in `auth.additional_redirect_urls`. Use the matching provider redirect instructions from Supabase. The app reads the local API origin and publishable key from `MAKERHUB_TEST_AUTH_URL` and `MAKERHUB_TEST_AUTH_KEY`. Both the MakerHub and Auth origins must be loopback. [Local Auth test guide](https://supabase.com/docs/guides/auth/testing-auth-flows) · [Template configuration](https://supabase.com/docs/guides/local-development/customizing-email-templates) · [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow)

With MakerHub running on loopback, an owner can create an invitation in Settings and open its link in a separate browser session. Select Create account and enter the sign-up code from Mailpit. Password recovery uses the same test inbox. Google is gated by `MAKERHUB_TEST_AUTH_GOOGLE=true` and Apple by `MAKERHUB_TEST_AUTH_APPLE=true`.

The automated checks use a local simulated Auth server and cover request shape, membership isolation, failed codes, profile changes, password reset, outages and a one-time PKCE exchange. Qualification against an actual Supabase CLI stack and approved OAuth credentials is pending. The public portal still needs separate network, RLS and storage qualification.
