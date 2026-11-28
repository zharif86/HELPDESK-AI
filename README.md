# AI IT Helpdesk

Phases 1–2 and Phase 3A–3B are implemented: administration, helpdesk tickets, and the Knowledge Base (backend + UI). AI providers, RAG, and the Assistant chat are not built yet.

## Run locally

PostgreSQL is started for you by the development script. It listens on `127.0.0.1:5433` and is not published to the network.

```bash
npm install
npm run dev
```

Open http://localhost:3000. Copy `.env.example` to `.env` before the first run and set `ADMIN_EMAIL`, `ADMIN_NAME`, and `ADMIN_PASSWORD`. The seed refuses short or well-known placeholder passwords.

## Checks

```bash
npm run lint
npm run typecheck
npx prisma validate
npm test
```

Tests use a separate database named `helpdesk_test`. They do not truncate the development database.

## Documents

- [ARCHITECTURE.md](ARCHITECTURE.md)
- [DATABASE_DESIGN.md](DATABASE_DESIGN.md)
- [AI_ARCHITECTURE.md](AI_ARCHITECTURE.md)
- [AI_SECURITY.md](AI_SECURITY.md)
- [PHASE3_IMPLEMENTATION_PLAN.md](PHASE3_IMPLEMENTATION_PLAN.md)
- [PHASE3A_COMPLETION_REPORT.md](PHASE3A_COMPLETION_REPORT.md)
- [PHASE3B_COMPLETION_REPORT.md](PHASE3B_COMPLETION_REPORT.md)
- [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md)
- [SECURITY.md](SECURITY.md)
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
- [ADMIN_GUIDE.md](ADMIN_GUIDE.md)
- [USER_GUIDE.md](USER_GUIDE.md)
- [TESTING_GUIDE.md](TESTING_GUIDE.md)
- [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)
- [CHANGELOG.md](CHANGELOG.md)
- [PHASE1_COMPLETION_REPORT.md](PHASE1_COMPLETION_REPORT.md)
