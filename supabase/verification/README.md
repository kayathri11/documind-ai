# Phase 3 Steps 23F–26 integration preparation

The source is on `feat/phase-3-security-hardening`. The user-supplied hosted catalog snapshot has been reviewed without connecting to the hosted database. The repository's public Supabase settings authenticate the app to the Data API and do not authorize catalog, grant, trigger, or migration-history inspection.

## 1. Hosted inspection and comparison

Use an existing approved PostgreSQL service profile on a machine with `psql`. Keep the connection parameters and password in the existing secret manager or a private libpq configuration. A role used to inspect the bucket needs read access to its metadata. A profile that cannot see migration history, policies, or bucket metadata leaves those areas unverified.

```sh
umask 077
PGOPTIONS='-c default_transaction_read_only=on' \
  psql 'service=documind-phase3-hosted-readonly' -X -v ON_ERROR_STOP=1 \
  -f supabase/verification/inspect-phase3.sql > /tmp/documind-phase3-hosted-report.txt
```

The [inspection SQL](inspect-phase3.sql) explicitly opens a read-only transaction and rolls it back. It emits relation and column metadata, constraints and FK delete actions, table and column grants, role memberships, RLS flags and policy metadata, trigger metadata, migration version numbers, and the `documents` bucket settings. It checks the consolidated migration's expected legacy table shape, types, primary keys, overlapping FKs, and version collisions. Policy expressions, trigger bodies and arguments, migration bodies, file paths, and user rows stay out of the report.

Review the hosted report against the [consolidated migration](../migrations/20261224000300_phase3_documents.sql). Resolve unexpected required columns, foreign-key overlaps, previous draft versions, public bucket flags, disabled Storage RLS, and migration-owned object collisions. Privately inspect existing policy expressions, triggered functions, views, and executable RPCs for paths around the new rules. Take a schema-only snapshot or reproduce the existing shape in a separate disposable environment before rehearsing legacy adoption. The report cannot establish that existing rows satisfy new constraints or that a live deployment is safe.

Run the [definition inspection query](inspect-phase3-definitions-sql-editor.sql) as a single statement in SQL Editor. The `phase3_definition_report` cell contains policy `USING` and `WITH CHECK` predicates for the application and Storage tables, application CHECKs and column defaults, and the definitions of non-internal Auth user INSERT triggers and their functions. A null predicate means PostgreSQL stores no explicit expression in that position. The query reconstructs definitions from system catalogs without reading user or Storage rows or invoking the inspected functions. Review the JSON privately. Schema source can contain embedded secrets or personal literals, so redact them before exporting or sharing. [PostgreSQL catalog definition functions](https://www.postgresql.org/docs/17/functions-info.html)

Run [the aggregate adoption preflight](preflight-phase3-adoption.sql) in SQL Editor after confirming the catalog still matches the reviewed snapshot. Use an authorized role with unrestricted read visibility. `counts_reliable_for_full_tables` must be `true`. Resolve invalid formats, orphaned relationships, owner conflicts, unexpected inherited grants, and triggers that could affect backfill before approval. A nonzero `conversation_owners_to_backfill` is expected on this legacy shape. Inventory differences require review and do not authorize reconciliation or deletion.

The [legacy SQL fixture](../tests/fixtures/phase3_legacy.sql) models the report's table types, named foreign keys and checks, policy roles and commands, broad grants, private bucket limits, and signup trigger metadata. Its defaults, CHECK expressions, policy predicates and trigger body are representative because the report deliberately omits those definitions. No hosted data is copied. After applying that fixture in an empty disposable stack, use `PHASE3_SUPABASE_CLI="$phase3_cli" node supabase/verification/legacy-fixture-storage.mjs seed "$phase3_stack"` to seed the two synthetic PDFs through Storage. Use `verify` in place of `seed` after rollback or adoption to check the bytes. [The adoption assertions](../tests/phase3_adoption.sql) can check either the unchanged schema after an injected rollback (`-v rolled_back=true`) or the migrated schema (`-v rolled_back=false`).

## 2. Local disposable stack and separate approvals

Use Supabase CLI 3.8.0 and Docker. This path uses local resources and Mailpit and requires no hosted project or paid service. Keep all local service ports private. The app binds to `127.0.0.1:43173`, the local API uses `127.0.0.1:55421`, and Mailpit uses `127.0.0.1:55424`. The template opts out of seeding and uses a 120-second access-token lifetime for expiry testing. [Supabase CLI local workflow](https://supabase.com/docs/guides/local-development/cli/getting-started), [Supabase Auth test email](https://supabase.com/docs/guides/auth/testing-auth-flows)

The current Codespace has a validated template at `/tmp/documind-phase3-integration/supabase/config.toml` and CLI at `/tmp/documind-phase3-supabase-cli/node_modules/.bin/supabase`. On a different machine, use an installed CLI and prepare the workdir with `mkdir -p` and `install -m 0644 supabase/verification/local-config.toml "$phase3_stack/supabase/config.toml"`.

After approval to start the local stack, use the prepared workdir with its migration directory absent or empty. The startup bootstraps the local Supabase platform. The DocuMind migration is still withheld at this point.

```sh
export SUPABASE_TELEMETRY_DISABLED=1
phase3_cli=/tmp/documind-phase3-supabase-cli/node_modules/.bin/supabase
phase3_stack=/tmp/documind-phase3-integration
umask 077
test -z "$(find "$phase3_stack/supabase" -path '*/migrations/*.sql' -print)" &&
  "$phase3_cli" --workdir "$phase3_stack" start > "$phase3_stack/start.private.log" 2>&1
```

Keep the log private because the CLI may include local keys. After separate approval to apply the DocuMind migration **to this local stack**, stage exactly the consolidated file, preview the plan, and apply with the same isolated workdir. Supabase CLI v3 defaults to the local stack when these database commands have no remote flag. [Local and hosted CLI targets](https://supabase.com/docs/guides/local-development/local-and-hosted-projects)

```sh
mkdir -p "$phase3_stack/supabase/migrations"
install -m 0644 supabase/migrations/20261224000300_phase3_documents.sql \
  "$phase3_stack/supabase/migrations/20261224000300_phase3_documents.sql"
"$phase3_cli" --workdir "$phase3_stack" db push --dry-run --skip-vault
# After confirming the preview shows only the intended version:
"$phase3_cli" --workdir "$phase3_stack" db push --skip-vault
"$phase3_cli" --workdir "$phase3_stack" migration list
```

## 3. Run the disposable end-to-end suite

```sh
PHASE3_SUPABASE_CLI="$phase3_cli" npm run test:integration -- "$phase3_stack"
```

The [launcher](run-local.mjs) rejects non-local API URLs and linked workdirs. It captures local CLI status in memory and exports only the settings used by the test app. The [suite](../../tests/phase3-integration.mjs) creates two unique synthetic accounts, opens their local Mailpit confirmations, and verifies PKCE exchange, password login, profile isolation, lost-key recovery after actual object Storage, concurrent quota admission, account-specific rate limiting, authorized deletion, direct Data API and Storage denial, expiry-driven proxy refresh, and sign-out. The app uses an 8 KiB test quota and eight upload attempts per 300 seconds to exercise limits with tiny fixtures. The refresh check waits for a real access token to expire, so allow roughly two minutes beyond the other checks.

The default launcher verifies the normal production build. When the environment blocks Turbopack's worker port, set `PHASE3_BUILD_ENGINE=webpack` on that command to run the integration cases separately. Record the default-build failure and the integration result independently. The test identities and Mailpit messages remain in the disposable stack for debugging. The suite removes only its explicitly owned PDF fixtures through the app. Stopping the local stack preserves its volumes for review.

## 4. Completion gates

- **23F:** Run the suite and record real Auth, Storage, and PostgREST results and any deviations. Review the hosted catalog report and legacy migration blockers.
- **24:** Verify fresh local adoption and rehearse the target's existing schema using synthetic rows in a separate disposable instance. Record the migration version and rollback evidence.
- **25:** Resolve reproduced defects and rerun the affected checks. Keep browser signup and logout UI smoke checks and any remaining deployment differences in the report.
- **26:** Verify lint, type checks, the default build on a suitable machine, automated tests, and the reviewed worktree. Leave review bundles out of any eventual commit. Hosted rollout, push, and merge require their own approval.
