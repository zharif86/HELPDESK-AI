# Security

Phase 1 controls remain in force (passwords, lockout, sessions, CSRF origin checks on Server Actions, privilege escalation rules, last-administrator protection, audit redaction). Phase 2 adds the following.

## Ticket access

Every ticket read and mutation loads the ticket and runs `assertCanViewTicket`. Changing a ticket id in the URL or form cannot bypass that check. Employees see their own tickets. Department heads see their department tree. IT managers and system administrators with `tickets.read` see the organisation. Technicians without org-wide read see assigned tickets and the unassigned queue only.

## Workflow

Status transitions are validated server-side against `TICKET_TRANSITIONS`. Resolution, reopen, and cancellation reasons are required where the workflow demands them. Ticket numbers cannot be set by clients.

## Comments and attachments

Internal notes and internal attachments are filtered out for callers without `tickets.internal_note`. Uploads validate extension and sniffed content type, reject executables, cap size at 5 MB, use random storage keys, and block path traversal. Files are stored under `.data/attachments`, not in `public/`. Downloads re-check authorisation.

## Knowledge Base (Phase 3A / 3B.1)

Article create/update/workflow mutations require manager/admin knowledge permissions. TECHNICIAN, EMPLOYEE, and DEPARTMENT_HEAD may only read **published** articles and submit feedback. Draft, in-review, approved-unpublished, and archived articles are excluded from published search and from `listArticlesForRetrievalIndex`. Lifecycle transitions are validated against `KNOWLEDGE_TRANSITIONS`. Audit metadata redaction includes API-key related field names for future AI configuration.

### Retrieval index access (Phase 3C readiness)

`listArticlesForRetrievalIndex` is a privileged server boundary, not a public Server Action:

- **User caller:** must hold `knowledge.read` (managers / admins).
- **System job caller:** must present `KNOWLEDGE_INDEX_JOB_SECRET` from server environment (minimum length enforced).
- Results remain **published + non-deleted** only; attachment metadata may be included for traceability, but Phase 3C decides whether file text enters AI context.

### Attachment integrity

Knowledge attachments may be uploaded or deleted only while the article is `DRAFT`. Publish writes an audit row recording the attachment set for traceability.

### Author privacy

Callers without `knowledge.read` receive author/reviewer **name** only; email is redacted on article detail payloads.

## AI foundation (Phase 3C)

- AI is **disabled by default** (`ai_configurations.enabled = false`).
- Secrets (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `LOCAL_AI_API_KEY`, `KNOWLEDGE_INDEX_JOB_SECRET`) live only in environment variables.
- Outbound provider HTTP remains blocked unless `AI_ALLOW_EXTERNAL_PROVIDERS=true` (owner approval).
- RAG indexes **published** article text only; attachments are excluded in v1; emails/phones are stripped before index/prompt assembly.
- No silent cross-provider fallback. Usage logs store metadata and article numbers, not secrets or full prompts.
- Per-user hourly rate limits are enforced in application code via `ai_usage_logs`.
- Phase 3D conversations are owner-scoped (`ai.use` + `userId` match). Cross-user conversation access is denied. System prompts are never returned to the client.
- Phase 3E AI-to-Ticket requires `ai.use` + `tickets.create`, explicit confirmation (`confirm=yes`), and server-side idempotency keys. Requester is always the authenticated user. Ticket `source`/`aiSessionRef` are set only by the server integration path, never from client mass-assignment.

## Production seed

Development demonstration passwords remain blocked when `NODE_ENV=production`. Do not enable `SEED_DEMO_DATA` in production.
