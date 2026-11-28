# Phase 3C – AI Data Protection Design Note

**Project:** AI IT Helpdesk  
**Status:** Implemented in Phase 3C foundation (providers disabled by default; no outbound calls without owner kill-switch).  
**Constraint:** Do not send organisational content to external AI providers until `AI_ALLOW_EXTERNAL_PROVIDERS=true` is explicitly approved.

---

## 1. Goals

- Keep Knowledge Base and ticket content inside the organisation unless an authorised AI request explicitly requires a provider call.
- Minimise personal and sensitive data in any outbound payload.
- Make provider routing, attachment inclusion, and audit logging explicit and reviewable.

---

## 2. Published-only retrieval

| Rule | Detail |
| --- | --- |
| Corpus | Only `KnowledgeArticle` rows with `status = PUBLISHED` and `deletedAt = null`. |
| Index API | Call `listArticlesForRetrievalIndex` only with `RetrievalIndexCaller`: interactive `user` holding `knowledge.read`, or `system_job` with `KNOWLEDGE_INDEX_JOB_SECRET` (server env, never from the browser). |
| Chat retrieval | Runtime RAG search must reuse published-only filters (`searchPublishedKnowledge` or equivalent). Draft / IN_REVIEW / APPROVED / ARCHIVED content must never enter prompts. |
| Exposure | Do not expose index listing as a public route or Server Action. |

---

## 3. Personal information minimisation

Outbound AI payloads **must not** include:

- Author, reviewer, or commenter email addresses
- User passwords, session tokens, API keys, or provider credentials
- Attachment uploader identity beyond an opaque internal id (prefer omit)
- Free-text fields that are known to hold personal data (e.g. requester phone) unless redacted

Preferred article shape for providers:

- `number`, `title`, category code/name, tags, problem/solution text fields, locale, version
- Omit `author`, `reviewer`, and internal ids where not required for citation

Phase 3B.1 already redacts author/reviewer email for published-only readers (`knowledge.read_published` without `knowledge.read`). Phase 3C must apply the same (or stricter) stripping before any provider serialisation.

---

## 4. Attachment inclusion policy (v1 recommendation)

| Decision | Recommendation |
| --- | --- |
| Default | **Exclude attachment binaries and extracted text from RAG/chat v1.** |
| Metadata | Index may retain attachment id / originalName / mimeType / sizeBytes for audit and UI citations only. |
| Future opt-in | If file text is required later: allowlist MIME types (e.g. `text/plain`, `application/pdf`), size caps, virus/type checks already in place, per-article “include in AI” flag, and re-approval after attachment changes (already DRAFT-only mutations). |
| Download | HTTP download remains permission-gated; never make private storage public for AI convenience. |

---

## 5. Provider selection and data routing

- Store provider configuration server-side only (settings / env), never in client bundles.
- Each AI request records the **selected provider id and model id** before the call.
- Route traffic only to the configured provider endpoint for that request.
- Support an explicit “disabled / offline” mode that refuses outbound calls rather than guessing another vendor.

---

## 6. No silent provider fallback

- If the primary provider fails (timeout, 4xx/5xx, misconfiguration), return a controlled application error to the user.
- Do **not** automatically retry against a different vendor or model family unless the operator has configured an explicit, audited failover policy.
- Failover, if ever enabled, must be a deliberate setting with audit (`ai.failover.used`) including from/to provider ids — never implicit in SDK defaults.

---

## 7. AI request audit logging (no secrets)

Log at minimum:

- Actor id (or `system_job`)
- Feature (`chat`, `reindex`, `summarise`, …)
- Provider id + model id
- Token/usage metrics if returned
- Knowledge `sourceRef` list (article numbers) used in the prompt
- Outcome (`success` / `error` code) and latency
- Request id for correlation

Never log:

- API keys, bearer tokens, or webhook secrets
- Full raw prompts/responses containing organisational KB text in long-term audit (optional short-lived debug store behind admin flag only)
- Attachment file bytes

---

## 8. Credential separation

| Boundary | Rule |
| --- | --- |
| Env / secrets store | Provider API keys and `KNOWLEDGE_INDEX_JOB_SECRET` live only in server environment or encrypted settings. |
| API responses | Never return secret values in JSON, Server Action results, or error messages. |
| Client | Browser code receives only non-secret flags (e.g. “AI enabled”, model display name). |
| Redaction | Extend existing audit metadata redaction patterns for `apiKey`, `authorization`, `secret`, `token` field names. |

---

## 9. Implementation checklist (Phase 3C — delivered foundation)

1. Wire chat/RAG to published-only retrieval with `RetrievalIndexCaller`. ✅
2. Build prompt assembler that strips PII and excludes attachments by default. ✅
3. Add AI usage tables/migrations (additive only) for audit without secret columns. ✅
4. Implement provider client with explicit routing and hard fail on error. ✅ (mock + blocked external adapters)
5. Add integration tests proving draft content and author email never leave the tenancy boundary in serialised prompts (assert on outbound mock). ✅

---

## 10. Explicit non-goals for this note

- No live calls to external AI providers.
- No Phase 3C feature implementation in Phase 3B.1.
- No automatic permission revocation or production database changes.
