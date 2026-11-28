# AI architecture (approved design)

Status: **approved architecture for Phase 3**. Phase 3C delivered the provider abstraction, configuration, usage logging, and published-only RAG foundation (JSON vectors; external calls blocked by default). Phase 3D delivered the AI Assistant UI and conversation persistence at `/ai-assistant`. Phase 3E delivered user-confirmed AI-to-Ticket via the existing Ticket Service with idempotent submission records.

Related: `PHASE3_IMPLEMENTATION_PLAN.md`, `AI_SECURITY.md`, `DEVELOPMENT_ROADMAP.md`.

## Goals

- Help employees diagnose common IT issues in Bahasa Melayu and English before escalating to technicians.
- Ground answers in the organisation’s **published** Knowledge Base (RAG).
- Keep chat and embedding providers swappable without rewriting business services.
- Remain operational when providers are not configured (clear unavailable state; no fabricated answers).
- Convert conversations into Phase 2 tickets through the existing `createTicket` path after user confirmation.

## Layering

```
UI (3D/3B)
  -> Server Actions / route handlers (auth + permission)
    -> AI orchestration / Knowledge services (rules, RAG assembly, ticket draft)
      -> AiChatProvider | EmbeddingProvider (adapters)
      -> PostgreSQL (conversations, chunks, embeddings metadata + vectors as JSON)
      -> Private file storage (knowledge attachments)
```

Business services must depend on provider **interfaces**, never on a concrete SDK.

## Permissions (AI)

| Key | Who | Purpose |
| --- | --- | --- |
| `ai.use` | All five roles: SYSTEM_ADMIN, IT_MANAGER, TECHNICIAN, EMPLOYEE, DEPARTMENT_HEAD | Open Assistant, send messages, own conversations |
| `ai.configure` | SYSTEM_ADMIN only | Select providers/models, enable/disable AI, non-secret config |
| `ai.analytics` | SYSTEM_ADMIN, IT_MANAGER | Usage summaries and feedback aggregates |

Conversation access: a user with `ai.use` may only read/write conversations they own, unless a later admin-read permission is explicitly added. Do not expose other users’ conversations by ID guessing.

## Multi-provider design

### Interfaces

**`AiChatProvider`**

- `isAvailable(): Promise<boolean>`
- `chat(input): Promise<ChatResult>` — messages, system instructions, optional retrieved context pack, timeout
- Returns structured text, optional token usage, provider/model identifiers
- Throws / returns typed errors: timeout, rate limit, auth, unavailable, invalid request

**`EmbeddingProvider`**

- `isAvailable(): Promise<boolean>`
- `embed(texts: string[]): Promise<EmbeddingResult>`
- Returns vectors with `provider`, `model`, `dimensions`, `embeddingVersion`
- Same structured error model as chat

Chat and embedding are **independently configurable**. Example: chat via Gemini, embeddings via OpenAI — only if an administrator explicitly configures both.

### Provider categories (adapters)

| Category | Examples | Notes |
| --- | --- | --- |
| OpenAI-compatible | OpenAI API | Chat + embeddings adapters |
| Google Gemini | Gemini API | Chat + embeddings adapters |
| Local / self-hosted | OpenAI-compatible local gateway (e.g. internal endpoint) | Same interface; base URL + model from config/env |

Adding a provider means a new adapter module registered in a factory — not changes to RAG orchestration or ticket services.

### Configuration model

- **Secrets** (API keys): environment variables only. Never stored in audit metadata. Never returned to the browser.
- **Non-secret settings** (selected provider keys, model names, timeouts, rate limits, enable flag): `ai_configurations` (or equivalent) managed by SYSTEM_ADMIN via `ai.configure`.
- Availability check runs before each user-facing generation; if unavailable → structured `AiUnavailable` response and UI message.
- **No automatic cross-provider fallback** that sends organisational prompts or article text to another vendor unless the administrator has explicitly configured and approved that path. Default: fail closed to the configured provider’s error / unavailable state.

### Operational controls

- Per-user and per-organisation rate limits (application-level).
- Request timeouts on all outbound provider calls.
- `ai_usage_logs`: actor, conversation (optional), provider, model, operation (`chat` | `embed`), latency, token/usage counters, outcome — **no raw prompts containing secrets; redact aggressively**.
- Structured provider errors mapped to safe user-facing messages.

## RAG pipeline

### Publish → index

```
Article reaches PUBLISHED
  -> chunk article fields (title, problem, symptoms, causes, steps, warnings, escalation)
  -> embed chunks with the active EmbeddingProvider
  -> store document_chunks + document_embeddings
       (provider, model, dimensions, embeddingVersion, articleId, chunkIndex, locale hints)
```

### Update / archive → re-index

| Event | Index action |
| --- | --- |
| Content change while PUBLISHED | Re-chunk and re-embed; replace prior chunks for that article |
| Unpublish / ARCHIVED / soft-delete | Remove or mark chunks inactive so retrieval skips them |
| DRAFT / IN_REVIEW / APPROVED (not published) | Never indexed for RAG |

Rejected content lives as `IN_REVIEW → DRAFT` and is never retrieved.

### Query → answer

```
User message (+ conversation history)
  -> embed query with same provider/model/dimensions/version family as the index
  -> similarity search only among active chunks for PUBLISHED articles
  -> relevance threshold; drop weak matches
  -> assemble context pack with article number, title, excerpt, locale
  -> AiChatProvider generates troubleshooting reply with mandatory source list
  -> persist messages; record usage
```

**Compatibility rule:** never compare a query embedding to stored vectors from a different provider, model, dimension, or embedding version. If the active embedding configuration changes, re-index published articles before serving RAG answers (or serve “re-index required” unavailable until done).

### Languages

- Articles carry locale (`EN`, `MS`, `BOTH`).
- Assistant detects or follows user language (BM/EN).
- Retrieval may prefer matching locale but may include `BOTH` and cross-locale hits when relevance is high; the model must answer in the user’s language.

### Source attribution

Every grounded answer must cite Knowledge Base article reference numbers (and titles). If no chunk passes the threshold, the assistant must say knowledge is insufficient and continue with safe diagnostic questions — not invent procedures as if they came from the KB.

## Data entities (Phase 3C+)

Planned tables (separate migration from Knowledge Base 3A):

- `ai_conversations`, `ai_messages`
- `ai_response_feedback`
- `ai_configurations`
- `document_chunks`, `document_embeddings`
- `ai_usage_logs`

Embedding rows store vector as JSON float array (no pgvector dependency). Metadata: `provider`, `model`, `dimensions`, `embeddingVersion`, `articleId`, `chunkId`.

## Ticket integration (Phase 3E)

- Build a **draft** from the conversation (title, description, symptoms, steps tried, suggested priority/category).
- User reviews and confirms.
- Call existing Phase 2 `createTicket` with `source: AI` and `aiSessionRef` / diagnostic fields.
- No parallel ticketing workflow.

## Failure modes

| Condition | Behaviour |
| --- | --- |
| No API key / provider disabled | Assistant shows configuration message; KB still works |
| Provider timeout / rate limit | Safe error; retry guidance; log usage failure |
| Embedding config changed, index stale | Block RAG until re-index; do not mix vector spaces |
| Empty retrieval | Honest “insufficient KB match” + diagnostic questions |

## What this document is not

Runtime API contracts, package versions, and exact UI wireframes will be finalised during 3C–3D implementation. Behaviour and security constraints here are binding for that work.
