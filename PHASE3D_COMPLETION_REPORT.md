# Phase 3D – Completion Report

**Project:** AI IT Helpdesk  
**Authorisation:** Phase 3D only  
**Date:** 28 Nov 2026  

---

## 1. Executive summary

Phase 3D delivered the **AI IT Assistant** user experience on top of the Phase 3C provider/RAG foundation:

- Route `/ai-assistant` with conversation sidebar, message workspace, suggested ICT prompts, BM/EN-aware mock troubleshooting replies, KB source attribution, and response feedback.
- Additive persistence for conversations, messages, and feedback with **owner-only** access.
- Reuses Phase 3C orchestration, retrieval, rate limiting, usage logging, and kill-switch.
- AI remains **disabled by default**; external provider HTTP remains blocked.
- **Phase 3E (AI-to-Ticket) was not started.**

---

## 2. Implemented features

| Feature | Status |
| --- | --- |
| Assistant UI `/ai-assistant` and `/ai-assistant/[id]` | Done |
| Suggested ICT questions (clickable) | Done |
| Conversation create / list / open / rename / delete | Done |
| Send message → grounded answer (mock) | Done |
| Loading / error / disabled states | Done |
| KB source refs with article links | Done |
| Helpful / not helpful feedback | Done |
| BM/EN response behaviour (mock heuristic) | Done |
| Nav entry for all roles with `ai.use` | Done |
| AI-to-Ticket | **Not in scope (3E)** |
| Real OpenAI/Gemini HTTP | **Not activated** |

---

## 3. Architecture and processing flow

```
UI (/ai-assistant)
  -> Server Actions (ai.use)
    -> ai-conversation-service (ownership + Zod)
      -> generateGroundedAnswer (Phase 3C)
        -> rate limit + retrieveKnowledgeForRag + chat provider
      -> persist USER + ASSISTANT messages + sourceRefs
      -> optional ai_message_feedback
```

System prompts stay server-side (`TROUBLESHOOTING_SYSTEM_PROMPT`). Clients receive message text, citation metadata, and safe errors only.

---

## 4. Database changes

**Migration:** `20261128140000_phase3d_ai_assistant` (additive)

| Table | Purpose |
| --- | --- |
| `ai_conversations` | Owner threads (`ACTIVE` / `ARCHIVED`) |
| `ai_conversation_messages` | USER/ASSISTANT content, provider/model, source_refs, errors |
| `ai_message_feedback` | One feedback row per assistant message |

Applied safely to `helpdesk` and `helpdesk_test`. No resets; prior migrations untouched.

---

## 5. Permission matrix

| Capability | Roles |
| --- | --- |
| Use assistant (`ai.use`) | All five roles |
| Configure AI (`ai.configure`) | SYSTEM_ADMIN only (unchanged) |
| Analytics (`ai.analytics`) | SYSTEM_ADMIN, IT_MANAGER (unchanged) |
| Conversation access | Owner only |

No new permissions were invented for the UI.

---

## 6. Security controls

- Auth + `ai.use` on pages and actions.
- Ownership asserted on every get/send/rename/delete/feedback path.
- Zod validation (empty/long messages, feedback).
- Rate limiting via Phase 3C.
- Disabled AI returns clear unavailable UX / `AiError`.
- No client-side provider calls; kill-switch preserved.
- No silent provider fallback.
- Prompt-injection style user text tested; mock refuses to invent KB numbers or leak system prompt.
- AI output rendered as plain text (`whitespace-pre-wrap`), not HTML.
- Failed replies persisted without stack traces.

---

## 7. Files added and modified

### Added

- `src/app/(app)/ai-assistant/page.tsx`
- `src/app/(app)/ai-assistant/[id]/page.tsx`
- `src/components/ai/assistant-chat.tsx`
- `src/components/ai/pending-button.tsx`
- `src/lib/ai-assistant.ts`
- `src/server/ai/conversation-access.ts`
- `src/server/ai/prompts.ts`
- `src/server/services/ai-conversation-service.ts`
- `src/server/actions/ai-assistant-actions.ts`
- `src/server/validators/ai-assistant.ts`
- `prisma/migrations/20261128140000_phase3d_ai_assistant/migration.sql`
- `tests/phase3d-ai-assistant.test.ts`
- `PHASE3D_COMPLETION_REPORT.md`

### Modified (selected)

- `prisma/schema.prisma`
- `src/lib/navigation.ts`, `src/components/side-nav.tsx`, `src/lib/notices.ts`
- `src/server/services/ai-orchestration-service.ts`, `src/server/ai/providers/mock.ts`
- `tests/helpers.ts`
- Docs: `CHANGELOG.md`, `ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `AI_ARCHITECTURE.md`, `AI_SECURITY.md`, `SECURITY.md`

---

## 8. Automated test results

| Suite | Result |
| --- | --- |
| Vitest full suite | **Pass** — 12 files, **61** tests |
| Phase 3D tests | Conversation ownership, messaging, RAG grounding, feedback, five-role access, rate limit, injection resistance |

---

## 9. TypeScript, ESLint, Prisma

| Check | Result |
| --- | --- |
| `npm run typecheck` | **Pass** |
| ESLint on changed files | **Pass** (after fixing setState-in-effect) |
| `npx prisma validate` | **Pass** |
| `prisma migrate deploy` | **Pass** on `helpdesk` and `helpdesk_test` |

---

## 10. Known limitations

1. Real vendor HTTP adapters still blocked / not implemented — mock only for answers.
2. AI disabled by default; admins must enable mock (or future approved providers) via `ai.configure`.
3. Conversation history sidebar loads first page (20) only.
4. Feedback UI is thumbs up/down without optional comment field in the form (schema supports comment; API tested).
5. Each grounded answer consumes multiple usage-log units (retrieve + chat) toward the hourly cap.
6. No streaming responses.
7. Ticket creation from chat is explicitly deferred to Phase 3E.

---

## 11. Manual testing instructions

1. Ensure DB migrations applied; start the app.
2. As SYSTEM_ADMIN, enable AI with **mock** chat + embedding providers (do not set `AI_ALLOW_EXTERNAL_PROVIDERS`).
3. Optionally publish a Wi-Fi/VPN article and wait for reindex (publish hook).
4. Sign in as EMPLOYEE → open **AI IT Assistant**.
5. Start from a suggested question; confirm reply, sources (if indexed), rename/delete, feedback.
6. Sign in as another user and confirm the first user’s conversation URL is inaccessible.
7. Disable AI in configuration and confirm unavailable state.

---

## 12. Confirmations

- **No external provider calls** were made; mock adapters only.
- **No organisational content** was sent to OpenAI, Gemini, or other external AI vendors.
- **Phase 3E was not started** (no AI-to-Ticket).

---

## 13. Stop condition

Phase 3D is complete. Awaiting explicit project-owner approval before any Phase 3E work.
