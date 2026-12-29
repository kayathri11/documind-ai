# Back up the Supabase development project from the Codespace

Use the existing remote Linux Codespace and its included allowance. The database procedure uses the already-cached PostgreSQL 17.12 image. The PDF procedure uses Node.js and the installed Supabase SDK. Avoid development writes while taking the database and PDF backups so they describe the same checkpoint. Store both backups in an approved private location outside the repository. Keep a protected copy before rebuilding or deleting the Codespace.

## Database archive

1. Open the intended Supabase development project. In **Connect → Session pooler → View parameters**, note the hostname and database user. Use port 5432 and the project database password for that account. Download the SSL root certificate from **Database Settings** into a private directory in the remote Codespace. Use the existing authorized account. The dump runs in read-only mode. [Supabase PostgreSQL connection instructions](https://supabase.com/docs/guides/database/psql)
2. From a Codespace Bash terminal, run this block. Enter the private directory containing the certificate, the certificate filename, the session-pooler host and the full pooler username. Password entry is hidden. The block prints the backup directory only after the archive and its table of contents are saved.

   ```bash
   (
     set +x
     set -euo pipefail
     umask 077
     phase3_image=public.ecr.aws/supabase/postgres:17.12.0.012
     docker image inspect "$phase3_image" >/dev/null
     IFS= read -r -p 'Absolute private backup directory (outside the repo): ' phase3_backup_root
     IFS= read -r -p 'SSL root certificate filename in that directory: ' phase3_cert
     IFS= read -r -p 'Session-pooler hostname: ' phase3_host
     IFS= read -r -p 'Session-pooler username: ' phase3_user
     test -s "$phase3_backup_root/$phase3_cert"
     test -n "$phase3_host"
     test -n "$phase3_user"
     phase3_backup=$(mktemp -d "$phase3_backup_root/documind-phase3.XXXXXX")
     phase3_partial="$phase3_backup/precutover.dump.partial"
     trap 'rm -f "$phase3_partial"' EXIT
     IFS= read -rs -p 'Database password: ' phase3_password
     printf '\n' >&2
     test -n "$phase3_password"

     { printf '%s\n' "$phase3_password"; cat -- "$phase3_backup_root/$phase3_cert"; } |
       docker run --rm -i --pull never --user postgres \
         --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777 --entrypoint bash "$phase3_image" -euc '
           umask 077
           connection_dir=$(mktemp -d)
           IFS= read -r password
           password=${password//\\/\\\\}
           password=${password//:/\\:}
           printf "*:*:*:*:%s\n" "$password" > "$connection_dir/pgpass"
           unset password
           cat > "$connection_dir/root.crt"
           export PGPASSFILE="$connection_dir/pgpass" PGSSLROOTCERT="$connection_dir/root.crt"
           export PGSSLMODE=verify-full PGCONNECT_TIMEOUT=15 PGOPTIONS="-c default_transaction_read_only=on"
           pg_dump --host="$1" --port=5432 --username="$2" --dbname=postgres \
             --no-password --format=custom
         ' phase3-dump "$phase3_host" "$phase3_user" > "$phase3_partial"
     unset phase3_password

     docker run --rm -i --pull never --network none --user postgres --entrypoint pg_restore \
       "$phase3_image" --list < "$phase3_partial" > "$phase3_backup/archive-toc.txt"
     mv -- "$phase3_partial" "$phase3_backup/precutover.dump"
     (cd "$phase3_backup" && sha256sum precutover.dump > SHA256SUMS)
     printf 'Backup directory: %s\n' "$phase3_backup"
   )
   ```

3. Inspect `archive-toc.txt` privately. It should cover the application schema and data, Auth users and identities, Storage metadata, and the custom trigger, grants and RLS policies. Inspect migration history if present. For proof of restorability, restore the archive into a fresh, isolated Supabase-compatible PostgreSQL 17 database with the required roles and extensions. In the disposable Supabase container, create a database named `phase3_development_restore` from `template0`, then stream the archive to `pg_restore`. Set `phase3_disposable_db_container` to the actual disposable container and `phase3_backup` to the private backup directory first. [PostgreSQL archive and restore](https://www.postgresql.org/docs/17/app-pgrestore.html)

   ```bash
   docker exec "$phase3_disposable_db_container" createdb -U supabase_admin -T template0 phase3_development_restore &&
     docker exec -i "$phase3_disposable_db_container" pg_restore -U supabase_admin \
       --dbname=phase3_development_restore --single-transaction --exit-on-error \
       < "$phase3_backup/precutover.dump"
   ```

   Compare restored counts and catalog definitions to the reviewed checkpoint. If the authorized account or provider blocks a full dump or restore, keep that gate open and use the documented Supabase export and restore path, including custom Auth and Storage definitions. [Supabase CLI backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

## Server-only key

1. In the same Supabase development project, open **Project Settings → API Keys** and copy an authorized `sb_secret_…` key from **Secret keys**. Use the database password only for the database archive. The two public Supabase variables continue to identify this same project with its URL and publishable key. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
2. In GitHub **Settings → Codespaces → New secret**, add `SUPABASE_SECRET_KEY` as an account-specific Codespaces secret and grant access to the DocuMind AI repository only. Stop and restart the existing Codespace, then start the dev server from a fresh terminal when needed. The app already reads this unprefixed value from its server-only client. Keep the key out of .env copies, Git, forwarding links, chat and shell commands. [GitHub Codespaces secrets](https://docs.github.com/en/codespaces/managing-your-codespaces/managing-your-account-specific-secrets-for-github-codespaces)
3. Check presence without showing the value.

   ```bash
   node -e 'const ok = process.env.SUPABASE_SECRET_KEY?.startsWith("sb_secret_"); console.log(ok ? "Server secret is configured" : "Server secret is missing or has the wrong prefix"); process.exitCode = ok ? 0 : 1'
   ```

## Existing PDF

In the restarted Codespace terminal, run this block from the repository root. Use the private directory printed by the database backup, and type the intended development project URL shown in its Dashboard. The script stops if the project URL differs from the app configuration, if the reviewed one-document checkpoint has changed, or if the PDF metadata disagrees with the bytes. It downloads the object directly from the private bucket and writes a separate local copy and manifest. [Supabase private Storage downloads](https://supabase.com/docs/guides/storage/serving/downloads)

```bash
(
  set +x
  set -euo pipefail
  umask 077
  IFS= read -r -p 'Private backup directory printed by the database step: ' phase3_backup
  IFS= read -r -p 'Development Supabase project URL from Dashboard: ' phase3_project_url
  test -s "$phase3_backup/precutover.dump"
  node --env-file=.env.local --input-type=module - "$phase3_backup" "$phase3_project_url" <<'NODE'
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const [backupDirectory, expectedUrl] = process.argv.slice(2);
const serverKey = process.env.SUPABASE_SECRET_KEY;

try {
  const endpoint = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const expected = new URL(expectedUrl);
  if (endpoint.protocol !== "https:" || endpoint.href !== expected.href ||
      endpoint.username || endpoint.password || endpoint.pathname !== "/" ||
      endpoint.search || endpoint.hash || !serverKey?.startsWith("sb_secret_")) {
    throw new Error("Check the development project URL and Codespaces server secret.");
  }
  const client = createClient(endpoint.origin, serverKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: documents, error: metadataError } = await client.from("documents")
    .select("id,user_id,file_path,file_size").limit(2);
  if (metadataError || documents?.length !== 1) {
    throw new Error("Could not confirm the one-document checkpoint. Check access and the hosted preflight.");
  }
  const [document] = documents;
  if (document.file_path !== `${document.user_id}/${document.id}/document.pdf`) {
    throw new Error("The stored document path is incompatible with the reviewed checkpoint.");
  }
  const { data: pdf, error: downloadError } = await client.storage.from("documents").download(document.file_path);
  if (downloadError || !pdf) throw new Error("The private PDF download failed.");
  const bytes = Buffer.from(await pdf.arrayBuffer());
  if (bytes.byteLength !== Number(document.file_size) || bytes.subarray(0, 5).toString() !== "%PDF-") {
    throw new Error("The downloaded PDF does not match the stored size and header.");
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await writeFile(join(backupDirectory, "existing.pdf"), bytes, { flag: "wx", mode: 0o600 });
  await writeFile(join(backupDirectory, "pdf-manifest.json"), JSON.stringify({
    bucket: "documents", path: document.file_path, bytes: bytes.byteLength, mimeType: pdf.type, sha256,
  }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  console.log("Existing PDF and private manifest saved.");
} catch (error) {
  const messages = new Set([
    "Check the development project URL and Codespaces server secret.",
    "Could not confirm the one-document checkpoint. Check access and the hosted preflight.",
    "The stored document path is incompatible with the reviewed checkpoint.",
    "The private PDF download failed.",
    "The downloaded PDF does not match the stored size and header.",
  ]);
  console.error(messages.has(error.message) ? error.message : "PDF backup could not be completed. Check private file permissions, connectivity and any existing backup files.");
  process.exitCode = 1;
}
NODE
)
```

Compare the local SHA-256 with the manifest and keep the object path, checksum and bytes private. If a backup file already exists, use a fresh backup directory to preserve it. The PDF stays separate from the database archive, which contains Storage metadata. For the real restore check, use an approved isolated Storage target and compare its redownloaded bytes with the private checksum. [Supabase backup scope](https://supabase.com/docs/guides/platform/backups)
