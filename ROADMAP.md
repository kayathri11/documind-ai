# DocuMind AI roadmap

[PROJECT_STATUS.md](PROJECT_STATUS.md) records the local Phase 3 evidence and the outstanding Supabase integration checks. The [database rollout runbook](supabase/README.md) describes the disposable rehearsal and the separately approved live migration.

## Phase 3 — Authentication and persistence completion

| Step | Work and dependencies | Acceptance criteria |
| --- | --- | --- |
| **23F — Persistence and security testing** | Seven disposable end-to-end scenarios, 49 SQL policy assertions and seven hosted smoke scenarios passed. The hosted tests exercised Auth sessions, owner isolation, Data API and Storage denial, document lifecycle, quotas and rate limits. | Hosted development verification is complete. Verify Vercel and production Auth at deployment. |
| **24 — Version-controlled SQL migrations** | The approved hosted preview and history contain only `20261224000300`. The original Auth user, profile, document and PDF were preserved. The private database and PDF backups remain intact. | Hosted development adoption is complete. New hosted targets require their own approval. |
| **25 — Code review and remediation** | Review the auth, profile, storage, and document flows using Step 23F evidence and the migration baseline. Prioritize ownership enforcement, policy gaps, and partial failures. | Confirmed defects have fixes and regression tests. Review user-facing copy against shipped features. Record any outstanding risk with its scope and evidence. |
| **26 — Final verification and commit** | Complete Steps 23F–25 and review the feature-branch diff. | Use the completed build and test evidence for the development checkpoint. Document coverage limits and obtain approval to commit the reviewed Phase 3 work. Merging to `main` requires approval. |

## Phase 4 — Document processing and vector storage

**Depends on** Phase 3's verified ownership rules and migration baseline. Check current Gemini embedding availability, dimensions and quotas, and Supabase resource limits before selecting a model and index.

- Extract PDF text with page-level metadata, split it into chunks with configurable overlap, and store chunks and Gemini-compatible embeddings in PostgreSQL with pgvector. Add document-scoped similarity search.
- Enforce ownership during retrieval and support bounded, retryable processing with consistent `pending`, `processing`, `completed`, and `failed` states. Prevent duplicate jobs and uncontrolled provider calls.
- Use `storage_state = 'ready'` before processing and keep storage lifecycle separate from processing status. Add only the backend grants needed for worker state transitions. Plan monitoring and reconciliation of abandoned uploads and incomplete removals before relying on asynchronous processing.
- **Acceptance:** A text PDF indexes reproducibly with page references. Owner-scoped retrieval returns relevant chunks, and isolation is verified with a second account. Empty, corrupted, encrypted, and scanned PDFs have explicit outcomes. Retries and concurrent requests avoid duplicate chunks and repeated work beyond documented limits.

## Phase 5 — Retrieval-augmented generation

**Depends on** Phase 4 retrieval and page provenance. Confirm the Gemini model and usage budget before enabling requests.

- Retrieve relevant chunks for the selected document, pass them to Gemini as untrusted context, and stream grounded answers with page-level citations. Bound prompt size, retrieval volume, request frequency, and output size.
- Store conversations and messages with owner-scoped access and add history. Define behavior for insufficient context, provider errors, interrupted streams, and document deletion.
- Use the Phase 3 conversation and message schema. Add explicit permissions for trusted message writes when integrated, with assistant roles assigned server-side. Keep browser write restrictions in place.
- **Acceptance:** Supported answers cite matching document pages. The app handles insufficient context without inventing answers and tests cover instructions embedded in documents. Conversations survive reload and remain isolated between users. Rate and context limits, error recovery, and stream handling are verified.

## Phase 6 — Production readiness

**Depends on** an end-to-end document and chat workflow from Phases 4–5.

- Establish unit, integration, and authorization coverage in CI. Review accessibility, responsive behavior, performance, structured errors, log redaction, and environment setup.
- Verify current Vercel request and runtime limits, Supabase Storage limits, and signup email delivery constraints. Choose and test an upload flow and email configuration compatible with the approved free tiers. Finalize the production migration and recovery strategy.
- **Acceptance:** CI runs reproducible checks. The target environment handles representative and boundary-sized uploads, public signup and confirmation, and full document chat. Manual accessibility and responsive checks and automated security results are recorded. Deployment and rollback procedures can be followed without exposing secrets or incurring unapproved costs.

## Phase 7 — Deployment and portfolio preparation

**Depends on** Phase 6 readiness and approval for any live migration.

- Deploy to Vercel with Supabase and verify authentication, upload, processing, and chat against the deployed configuration. Replace the starter README with setup, architecture, data flow, and deployment guidance.
- Prepare repeatable demos, evidence-based resume bullets, and technical interview questions and answers covering design decisions, failure handling, security, and trade-offs.
- **Acceptance:** The deployment passes smoke checks, the documented setup is reproducible, and portfolio materials match demonstrated capabilities and clearly identify limitations.

## Phase 8 — Agensi skill development

**Depends on** stable extraction, retrieval, or AI components and verified current Agensi requirements.

- Identify reusable components and package the selected workflow with `SKILL.md`, required metadata, scripts, and references. Keep the application and skill modular and use synthetic fixtures for validation.
- **Acceptance:** The skill runs from its documented inputs, passes applicable marketplace checks, and includes setup and failure guidance. Purchases and publication require approval.
