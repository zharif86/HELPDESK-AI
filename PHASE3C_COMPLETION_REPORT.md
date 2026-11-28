# Phase 3C – Completion Report

**Project:** AI IT Helpdesk  
**Authorisation:** Phase 3C only  
**Date:** 28 Nov 2026  
**Design basis:** `docs/AI_DATA_PROTECTION_PHASE3C.md`, `AI_ARCHITECTURE.md`, `AI_SECURITY.md`

---

## Executive summary

Phase 3C delivered a **provider-independent AI foundation** and **published-only RAG indexing/retrieval** without a chat UI and without real outbound provider calls.

- AI is **disabled by default**.
- External HTTP to OpenAI/Gemini/local gateways is **blocked** unless `AI_ALLOW_EXTERNAL_PROVIDERS=true`.
- Automated tests use **mock providers** and synthetic data only.
- **No organisational content was sent to external AI providers.**
- Phase 3D was **not** started.

---

## Architecture implemented

```
Services (config / index / retrieve / grounded answer)
  -> AiChatProvider | EmbeddingProvider (factory, explicit routing)
  -> PostgreSQL: ai_configurations, document_chunks, document_embeddings (JSON vectors), ai_usage_logs
  -> Env secrets only (never returned to clients)
```

Business logic depends on interfaces in `src/server/ai/types.ts`, not on a vendor SDK.

---

## Provider interfaces and adapters

| Adapter | Chat | Embedding | Notes |
| --- | --- | --- | --- |
| `disabled` | Yes | Yes | Default when AI off |
| `mock` | Yes | Yes | Deterministic vectors; tests / offline |
| `openai` | Yes | Yes | Structure present; outbound blocked by kill-switch |
| `gemini` | Yes | Yes | Same |
| `local_openai` | Yes | Yes | OpenAI-compatible local base URL; same kill-switch |

- Independent chat vs embedding selection in `ai_configurations`.
- Factory (`createChatProvider` / `createEmbeddingProvider`) performs **explicit routing only** — no silent vendor fallback.
- Capability catalogue: `PROVIDER_CAPABILITIES`.
- Errors use `AiError` with safe messages (no API keys in text).

---

## Configuration design

| Concern | Implementation |
| --- | --- |
| Non-secret settings | `ai_configurations` singleton (`id=default`) |
| Secrets | `OPENAI_API_KEY`, `GEMINI_API_KEY`, `LOCAL_AI_BASE_URL`, `LOCAL_AI_API_KEY` in env |
| Kill-switch | `AI_ALLOW_EXTERNAL_PROVIDERS` must be `true` for any real adapter call |
| Permissions | `ai.configure` SYSTEM_ADMIN; `ai.use` all five roles; `ai.analytics` admin + IT manager |
| Public status | `getAiRuntimeStatus` — labels/models/flags only, never credentials |

Seed/upsert keeps AI **enabled=false** after catalogue sync.

---

## RAG implementation

1. **Prepare** — `prepareArticleChunks` / `minimisePersonalInformation` / `serialiseArticleForProvider`  
   - Published article fields only  
   - Strip emails/phones/password-like tokens  
   - **Exclude attachments** (RAG v1)  
   - Omit author/reviewer from provider serialisation  
2. **Index** — `reindexPublishedArticle` replaces chunks; embeds when embedding provider available  
3. **Hooks** — publish → reindex; archive/restore → remove from index  
4. **Retrieve** — `retrieveKnowledgeForRag` embeds query, cosine-scores compatible vectors, filters by `minRetrievalScore`, requires published article ids + active chunks  
5. **Attribution** — results include article `number`, `title`, excerpt, score  
6. **Grounded answer foundation** — `generateGroundedAnswer` (server-only; no UI) uses configured chat provider + context pack  

Authorised corpus listing remains `listArticlesForRetrievalIndex(RetrievalIndexCaller)` — not a public Server Action.

---

## Database and vector storage decision

| Check | Result |
| --- | --- |
| PostgreSQL | 19.0 (local embedded) |
| Installed extensions | `plpgsql` only |
| `pgvector` available | **No** (`pg_available_extensions` empty for vector) |

**Decision:** Store embeddings as **JSON float arrays**; compute cosine similarity in Node.

**Trade-offs:**

- Pros: no extension install; works on current image; additive migration only; matches approved architecture.
- Cons: no ANN indexes; scan cost grows with corpus size — acceptable for foundation; revisit pgvector/external store later if needed.

**Migration:** `20261128120000_phase3c_ai_rag_foundation` (additive). Prior migrations untouched. No DB reset.

---

## Security and data protection controls

- Published-only indexing and retrieval (draft / in-review / approved-unpublished / archived excluded).
- Attachments excluded from RAG v1.
- PII minimisation before chunking and excerpts.
- Credentials server-side only; redaction keys extended for AI secrets.
- Usage logs: actor, feature, provider, model, outcome, latency, source article numbers — **no secrets, no full prompts**.
- External calls blocked by default kill-switch.
- Provider errors mapped through `AiError` / `safeAiErrorMessage`.

---

## Rate limiting

- Application-level per-user hourly limit from `ai_configurations.maxRequestsPerUserPerHour`.
- Counts `ai_usage_logs` rows for features `chat` | `embed` | `retrieve` | `reindex` in the last hour.
- On exceed: `AiError` `rate_limited` + usage row.
- **Infrastructure note:** No Redis/proxy dependency. Suitable for single-app deployments; multi-instance deployments share the DB counter (good) but lack distributed sliding windows beyond DB timestamps.

---

## Files added and modified

### Added (selected)

- `src/server/ai/**` — errors, types, external guard, similarity, prepare-content, usage, rate-limit, providers
- `src/server/services/ai-configuration-service.ts`
- `src/server/services/ai-indexing-service.ts`
- `src/server/services/ai-retrieval-service.ts`
- `src/server/services/ai-orchestration-service.ts`
- `src/server/validators/ai.ts`
- `prisma/migrations/20261128120000_phase3c_ai_rag_foundation/migration.sql`
- `tests/phase3c-ai-rag.test.ts`
- `scripts/inspect-pg-extensions.mjs`
- `PHASE3C_COMPLETION_REPORT.md`

### Modified (selected)

- `prisma/schema.prisma`
- `src/server/services/knowledge-article-service.ts` (publish/archive/restore index hooks)
- `src/server/access/sync.ts` (seed AI config disabled)
- `src/server/redact.ts`
- `tests/helpers.ts` (truncate AI tables)
- `.env.example`, `CHANGELOG.md`, `SECURITY.md`, `ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `AI_ARCHITECTURE.md`

---

## Tests and actual results

| Check | Result |
| --- | --- |
| Vitest full suite | **Pass** — 11 files, **55** tests |
| Phase 3C tests | Provider routing, no silent fallback, credential/PII protection, published-only RAG, archive removal, dimension consistency, rate limit, disabled-by-default, external block |
| `npm run typecheck` | **Pass** |
| ESLint (changed files) | **Pass** (0 errors after unused-import fix) |
| Prisma validate / migrate deploy | **Pass** on `helpdesk` and `helpdesk_test` |

**External provider integration was not verified with live vendor APIs** — only mocks and blocked adapters were exercised.

---

## Known limitations

1. No AI chat UI (Phase 3D).
2. OpenAI/Gemini/local adapters do not perform HTTP even when the kill-switch is on — activation still requires an approved follow-up to implement fetch clients.
3. JSON vector scan is linear; large corpora may need pgvector or another store later.
4. Publish reindex failures are swallowed after audit/index attempt so KB publish still succeeds if embedding is unavailable.
5. Conversation persistence tables are deferred to chat UI work.
6. Attachment text extraction remains out of scope.

---

## Confirmation

- **No real organisational content was sent to external AI providers during Phase 3C.**
- No production permission revocation or destructive database operations were performed.
- External provider calls remain disabled pending explicit owner approval.

---

## Stop condition

Phase 3C is complete. **Do not proceed to Phase 3D** until the project owner authorises it.
