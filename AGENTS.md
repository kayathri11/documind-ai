<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# DocuMind AI engineering instructions

Use [PROJECT_STATUS.md](PROJECT_STATUS.md) for the latest evidence and next approved task. Use [ROADMAP.md](ROADMAP.md) for phase dependencies and acceptance criteria. Keep both current as milestones advance.

## Engineering

- Inspect the relevant source, configuration, and installed framework documentation before editing. Follow existing App Router, React, Tailwind, and Supabase conventions.
- Preserve the planned architecture of Next.js, strict TypeScript, React, Tailwind CSS, Node.js, Supabase Auth/Postgres/Storage, pgvector, Gemini, GitHub, and Vercel. Document any compelling reason to change it.
- Keep code readable and modular, reuse existing behavior where it fits, and avoid unnecessary `any`, dependencies, and rewrites. Verify compatibility before adding a dependency. Keep the interface responsive and accessible.
- Add regression coverage for fixes. Describe placeholder behavior and incomplete work accurately. Resolve lint and type errors without suppressing them to pass verification.

## Security and cost

- Treat all request inputs and uploaded files as untrusted. Validate uploads on the server and treat extracted document content as data when building AI prompts.
- Authenticate protected operations and enforce ownership for documents, profiles, chunks, and conversations at the relevant boundaries. Preserve row-level security (RLS), private storage, and least-privilege access. Protect ownership and processing fields from user-controlled writes.
- Keep credentials out of Git, client bundles, terminal output, logs, and documentation. Keep privileged Supabase credentials server-only. Use synthetic data for tests and document unresolved risks and the limits of verification.
- Obtain explicit approval before destructive database operations or applying migrations to a live database.
- Target ₹0 in additional spending. Check current quotas and free-tier eligibility before selecting quota-dependent designs. Obtain explicit approval before enabling paid APIs or infrastructure, upgrading billing, or purchasing tools.

## Git and verification

- Inspect Git status before working and preserve existing user changes. Use feature branches for substantial implementation and keep changes logically grouped. Use conventional commit messages. Never force-push. Obtain approval before merging into `main`.
- At implementation milestones, run `npm run lint`, `npx tsc --noEmit`, `npm run build`, and relevant automated tests. Inspect results and resolve failures before calling the milestone complete. Report automated checks, manual checks, and untested behavior separately.
- Summarize changed files and verification evidence. Share reviewable diffs and context for external review. Check Agensi tool access in the current environment and obtain approval before publishing anything.
- At each completed milestone, explain what changed and why, the code and data flow, security considerations, trade-offs, bugs fixed, and interview questions with answers grounded in the implementation.
