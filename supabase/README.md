# Phase 3 hosted development cutover

[20261224000300_phase3_documents.sql](migrations/20261224000300_phase3_documents.sql) is the single deployable Phase 3 migration. It performs schema adoption, bucket checks and provisioning, grants, restrictive policies, profile setup, and upload controls in one transaction. The two earlier Phase 3 draft files were unpublished and have been superseded. If either draft or an equivalent change is already recorded in the target, stop and prepare a forward migration against that actual state.

Use the [integration verification guide](verification/README.md) for the read-only hosted comparison, the separate local start and migration approvals, and the disposable end-to-end suite.

## Test with disposable data

Apply the migration to a disposable Supabase database. Run the [SQL policy suite](tests/phase3_security.sql) with a disposable connection profile.

`psql 'service=documind-disposable' -X -v ON_ERROR_STOP=1 -f supabase/tests/phase3_security.sql`

The suite creates synthetic users, object metadata, and policies in a transaction that rolls back. Run `npm test` on Node.js 24 to exercise the route handlers and the installed Supabase SDK with a mocked HTTP transport. Build with synthetic public Supabase settings and run `npm run test:smoke` for anonymous route checks. Verify real Auth, the Data API and Storage with an anonymous client, two isolated accounts, and disposable PDFs.

For adoption, rehearse both an empty database and a schema-only replica of the target with synthetic legacy rows. Include a matching schema, a mismatched conversation owner, an unsupported required column, and a late DDL failure after permissions would have changed. Confirm the migration preserves compatible rows and policies or rolls back the entire change. Test quotas and throttling with separate PostgreSQL sessions, including an uncommitted reservation competing with another upload under the same account.

## Legacy compatibility and cutover

The existing hosted development project has applied `20261224000300` and passed the preservation and smoke checks. Use [PROJECT_STATUS.md](../PROJECT_STATUS.md#hosted-development-cutover-completed) for the evidence. The steps below describe the procedure for a future approved target.

### Owner checklist without hosted writes

This cutover updates the existing Supabase development project for the Codespace app. Vercel build, environment, domain, and production Auth checks belong to the future deployment. Use the current Codespace and free-tier allowance. A second hosted project is outside this rollout.

1. The development database archive was verified in an isolated restore. The Codespace server key was verified through the authorized PDF download, and the separate PDF backup matched its checksum. Keep both backups private. The [Codespace backup and secret setup guide](verification/development-backup.md) covers retaking a backup if the development checkpoint changes. Start the matching app from the Codespace when you verify the migration. If testing email confirmations through the Codespace, verify that the intended test origin's `/auth/confirm` callback is allowed and that the existing email configuration covers the test address. [Supabase Auth redirects](https://supabase.com/docs/guides/auth/redirect-urls)
2. The [hosted access inventory](verification/inspect-phase3-access-sql-editor.sql) covered `graphql_public` and `public`. It found no browser-accessible views, no relevant publication membership, and only the standard `graphql_public.graphql` entry point for `anon` and `authenticated`. GraphQL uses the calling role's grants and RLS. The repository review found no signed Storage URL generation. If any known external client issued a signed URL, account for its expiry and caching at cutover. [Supabase GraphQL security](https://supabase.com/docs/guides/graphql/security), [Storage signed URLs](https://supabase.com/docs/guides/storage/security/access-control)
3. Use the completed catalog, definition and data compatibility review, disposable dry-run and recovery rehearsal, Webpack build, and test evidence in [PROJECT_STATUS.md](../PROJECT_STATUS.md). Repeat affected checks if the migration or target changes. The [migration](migrations/20261224000300_phase3_documents.sql) is the only file for approval. Its reviewed SHA-256 is `f5fe7d432072f670a9f2c6618658e3d8656cabed85278632dd71430bf9164a7c`. Require explicit approval for the hosted development apply and any hosted synthetic writes. The hosted CLI preview belongs to that window because history initialization may write.

### After explicit hosted approval

1. Confirm the intended development project and migration checksum. Ask anyone sharing the project to stop writes during the window, stop old development app instances and let requests drain. Recheck the read-only catalog and aggregate preflight against the reviewed checkpoint. If data changed after backup, take a fresh backup before proceeding. Preview `supabase db push --remote --dry-run` from the reviewed migration directory and verified linked project. It must show only `20261224000300_phase3_documents.sql`. On explicit apply approval, use the same CLI and target with `supabase db push --remote`, then confirm history shows `20261224000300` once. [Supabase CLI database commands](https://supabase.com/docs/reference/cli/supabase-db-remote)
2. Check the migrated catalog and one preserved user/profile/document and corresponding private object before creating smoke-test rows. Verify browser grants, the private bucket, the composite conversation ownership FK and the documents-to-user `RESTRICT` action. Account deletion requires authorized document and Storage cleanup first. Document deletion still cascades to conversation and message rows. Run the matching feature-branch app from the Codespace.
3. With approval for hosted synthetic writes, use two disposable accounts for signup, refresh, ownership isolation, upload/recovery, quotas, rate limits, and test-file deletion. Verify that direct browser-side writes and Storage calls are denied and that the trusted server can read the expected object. Resume routine development after verification. Keep the existing document outside any cleanup or deletion test.
4. A failed SQL transaction rolls back its schema, permission and data changes. Check the catalog, data, Storage and migration history before resuming development on the old app version. If the migration committed and verification fails, keep writes paused. Use a reviewed forward fix or separately approved recovery and reconcile database rows and Storage objects changed since the backup. Verify the recovered data and app version together before resuming development.

## Upload limits and recovery

| Server environment variable | Default | Behavior |
| --- | --- | --- |
| `DOCUMENT_STORAGE_QUOTA_BYTES` | 26,214,400 bytes (25 MiB) | Sum of ready, unfinished, and deleting reservations for one account. Existing files count. |
| `DOCUMENT_UPLOAD_RATE_LIMIT` | 6 | Upload attempts per account per window, including retries and requests rejected after reaching the limiter. |
| `DOCUMENT_UPLOAD_WINDOW_SECONDS` | 900 | Fixed window starting at the first attempt after expiry. Over-limit requests receive HTTP 429 with `Retry-After`. |

Use positive integer settings and keep them consistent on all app replicas. Trusted PostgreSQL functions serialize account updates and requests that exceed quota return HTTP 403. Throttling occurs before multipart parsing. The 10 MiB per-file cap still applies. These per-account limits do not enforce a project-wide ceiling. Monitor aggregate Storage, egress, and database usage, including orphan objects and multi-account traffic. Supabase lists 1 GB of file storage on Free. [Supabase pricing](https://supabase.com/pricing)

- An unfinished upload is listed for its owner. Selecting the same filename and identical PDF bytes in Workspace resumes the reservation even after reload or re-login. If it already completed, the selection returns the existing document. Legacy documents without a recorded digest are outside content matching. A supplied retry key is account-scoped and cannot be reused for different bytes.
- Owners can explicitly discard an unfinished upload after 15 minutes without an admitted retry. The deletion guard and retry reservation use the same account lock. A pending deletion remains visible for retry and counts against quota until its row is removed. The app accepts Storage's removal acknowledgment or an explicit HTTP 404 with `NoSuchKey`. An authorization error, network or provider failure, missing bucket, or uncoded 404 cannot finalize deletion.
- PostgreSQL and Storage do not share a transaction. An interrupted request can still leave an orphan, including a late Storage write after an approved owner discard. No age-based job deletes files. After authorization, investigate aged reservations and object inventory without modifying user documents. Reconcile known paths only after in-flight work has drained, and use the Storage API for any explicitly approved removal. [Supabase object deletion](https://supabase.com/docs/guides/storage/management/delete-objects)

## Pagination deferral

The document list still uses the existing single, owner-scoped query with stable ordering. The hosted Data API's maximum row setting can truncate large libraries, including unfinished rows. Verify that setting and account sizes before rollout. Follow-up pagination should use a bounded cursor over `(created_at, id)` and a Load more control, preserving the current Documents panel and explicit recovery. Reselecting the same PDF can recover its row independently of listing.
