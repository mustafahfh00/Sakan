# Sakan

An Android-first student housing and roommate finder for university students in Sulaimani, Kurdistan Region of Iraq.

## Stack

- **Mobile:** Expo Router, React Native, NativeWind, TanStack Query
- **API:** Python 3.12, FastAPI, Pydantic, JWT auth
- **Database:** PostgreSQL + SQLAlchemy 2 + Alembic
- **Contract:** OpenAPI spec → Orval-generated React Query hooks and Zod schemas
- **Tooling:** pnpm workspaces, TypeScript 5.9

## Project structure

```
artifacts/
  sakan/             Expo mobile app
  api-server/        FastAPI backend
    app/             routes, models, schemas
    migrations/      Alembic migrations
    tests/           pytest suite (incl. OpenAPI contract test)
lib/
  api-spec/          OpenAPI spec + Orval config
  api-zod/           Zod schemas used by the app's forms
  api-client-react/  Generated React Query client
```

## Getting started

Requires Python 3.12, Node.js 24, pnpm, and a PostgreSQL database.

```bash
# Database (or use any Postgres you already have)
docker run -d --name sakan-postgres -p 5432:5432 \
  -e POSTGRES_USER=sakan -e POSTGRES_PASSWORD=sakan -e POSTGRES_DB=sakan_dev postgres:16-alpine

export DATABASE_URL=postgresql://sakan:sakan@localhost:5432/sakan_dev
export JWT_SECRET=$(openssl rand -hex 32)

# API
pnpm --filter @workspace/api-server run setup       # creates .venv
pnpm --filter @workspace/api-server run migrate
SEED_ADMIN_PASSWORD=change-me pnpm --filter @workspace/api-server run seed
pnpm --filter @workspace/api-server run dev         # http://localhost:8080/api/docs

# Mobile app
pnpm install
pnpm --filter @workspace/sakan run dev
```

## Useful commands

| Command | Description |
|---|---|
| `pnpm --filter @workspace/api-server run test` | Run the API tests (needs a `*_test` database, see `tests/conftest.py`) |
| `pnpm --filter @workspace/api-server run migration:new "add x"` | Generate an Alembic migration from `app/models.py` |
| `pnpm --filter @workspace/api-spec run codegen` | Regenerate the app's API client and Zod schemas |
| `pnpm run typecheck` | Typecheck the TypeScript packages |

## Status

- **Phase 1 (done):** email/password accounts for students and owners, university selection, editable profiles, five-tab app shell.
- **Phase 2 (done):** apartment and room listings with photos; search and filters (price, type, bedrooms, furnishing, gender, neighborhood, distance to the student's university); owners can edit, hide, mark rented, confirm availability and remove listings.
- **Next:** roommate matching, messaging, maps, and the AI housing assistant.
