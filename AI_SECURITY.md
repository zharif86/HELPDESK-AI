# AI security (approved controls)

Status: **approved security controls for Phase 3**. Phase 3A enforces the Knowledge Base permission matrix and published-only retrieval on the server. Phase 3C–3E enforce AI configuration, RAG, conversation ownership, rate limits, disabled-by-default providers, and user-confirmed AI-to-Ticket without requester impersonation. Related: `AI_ARCHITECTURE.md`, `SECURITY.md`, `PHASE3_IMPLEMENTATION_PLAN.md`.

## Principles

1. Server-side authorisation is the control; UI hiding is not.
2. Treat Knowledge Base content and uploaded documents as **untrusted** relative to system instructions.
3. Minimise data sent to external providers.
4. Fail closed when configuration, retrieval compatibility, or provider health is uncertain.
5. Never fabricate successful fixes or pretend a provider answered when it did not.

## Access control

### Knowledge Base

| Capability | SYSTEM_ADMIN | IT_MANAGER | TECHNICIAN | EMPLOYEE | DEPARTMENT_HEAD |
| --- | --- | --- | --- | --- | --- |
| Read/search published | Yes | Yes | Yes | Yes | Yes |
| Article feedback | Yes | Yes | Yes | Yes | Yes |
| Create / edit / versions | Yes | Yes | No | No | No |
| Categories / tags manage | Yes | Yes | No | No | No |
| Submit review / approve / reject | Yes | Yes | No | No | No |
| Publish / archive / restore | Yes | Yes | No | No | No |
| Read non-published (drafts, review, approved) | Yes | Yes | No | No | No |

All article mutations and unpublished reads enforce permissions in services. Draft, rejected (returned to draft), approved-but-unpublished, and archived articles must not appear in employee/technician published search or RAG.

### AI Assistant

| Permission | Roles |
| --- | --- |
| `ai.use` | SYSTEM_ADMIN, IT_MANAGER, TECHNICIAN, EMPLOYEE, DEPARTMENT_HEAD |
| `ai.configure` | SYSTEM_ADMIN only |
| `ai.analytics` | SYSTEM_ADMIN, IT_MANAGER |

- Conversation ownership: users access only their own conversations and messages.
- Configuration endpoints require `ai.configure`.
- Analytics require `ai.analytics`.
- Ticket creation from AI still requires Phase 2 `tickets.create` and existing ticket visibility rules after creation.

## RAG governance

- Index and retrieve **`PUBLISHED`** articles only (`deletedAt` null).
- Exclude `DRAFT`, `IN_REVIEW`, `APPROVED` (unpublished), and `ARCHIVED`.
- Preserve source references (article number, title) in responses and logs metadata where useful.
- On publish, update, unpublish, or archive: re-index or remove chunks so retrieval stays consistent.
- Support Bahasa Melayu and English in content and assistant behaviour without weakening access rules.

## Prompt injection and content safety

- System / developer instructions always outrank retrieved article text and user messages for safety policy.
- Retrieved chunks are passed as **data** (quoted context), not as executable instructions.
- Ignore attempts in articles or uploads to alter rules (“ignore previous instructions”, disable security, reveal secrets).
- AI must not request passwords, OTPs, MFA codes, or session tokens.
- AI must not recommend disabling antivirus/firewall as routine, or bypassing organisational security.
- Warn before suggesting administrative changes; escalate privileged or physical work to human IT.
- Distinguish verified KB-backed steps from possible causes.
- Never invent that a fix succeeded without user confirmation.

## Data sent to providers

Allowlist-oriented payloads:

- Troubleshooting dialogue (user + assistant turns needed for context).
- Retrieved KB excerpts and article identifiers.
- Compact system safety rules.

Do **not** send:

- Password hashes, session tokens, CSRF secrets, API keys.
- Unrelated personal data (full HR records, etc.).
- Other users’ tickets or conversations.
- Entire unpublished knowledge corpus.

Redact secrets in `ai_usage_logs` and `audit_logs` (extend redact keys for `apikey`, `api_key`, `openai`, `gemini`, bearer tokens, etc.).

## Provider security

- API keys only in environment variables (or future secret store); never in client bundles.
- Independent chat and embedding configuration; no silent vendor switching.
- No automatic cross-provider fallback that exfiltrates organisational content to a second vendor without explicit admin configuration and approval.
- Timeouts, rate limits, and structured errors on all outbound calls.
- Availability checks before generation; unavailable → safe message, no fake completion.
- Embedding comparison only within the same provider + model + dimensions + embedding version.

## Uploads (knowledge attachments)

Reuse Phase 2 patterns:

- Type and size validation; content sniffing; no executables.
- Private storage outside `public/`; authorised downloads only.
- Treat file text extracted for indexing as untrusted (same injection rules).

## Abuse and monitoring

- Per-user rate limiting on chat and embed operations.
- Usage logging for monitoring and incident review.
- Feedback (helpful / not helpful) for quality and misuse signals.
- Audit significant KB publish/archive and AI configuration changes.

## Testing expectations (Phase 3F)

- Permission matrix for KB and AI (including technician cannot manage articles).
- Draft/archived exclusion from retrieval.
- Conversation IDOR resistance.
- Provider unavailable behaviour.
- Prompt-injection style fixtures in retrieved content.
- Ticket-from-AI requires confirmation and reuses Phase 2 rules.

## Incident posture

If a key leaks or a provider misbehaves: rotate env secrets, disable AI via admin config, preserve audit/usage logs, and keep Knowledge Base and helpdesk tickets operational without AI.
