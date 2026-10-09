# Sakan

An Android-first student housing and roommate finder for university students in Sulaimani, Kurdistan Region of Iraq.

## Stack

- **Mobile:** Expo Router, React Native, NativeWind, TanStack Query
- **API:** Express 5, JWT auth, Zod validation
- **Database:** PostgreSQL + Drizzle ORM
- **Contract:** OpenAPI spec → Orval-generated React Query hooks and Zod schemas
- **Tooling:** pnpm workspaces, TypeScript 5.9, esbuild

## Project structure

```
artifacts/
  sakan/          Expo mobile app
  api-server/     Express API
lib/
  db/             Drizzle schema and migrations
  api-spec/       OpenAPI spec + Orval config
  api-zod/        Shared Zod schemas
  api-client-react/  Generated React Query client
```

## Getting started

Requires Node.js 24, pnpm, and a PostgreSQL database.

```bash
pnpm install

# Environment
export DATABASE_URL=postgres://...
export JWT_SECRET=...

# Database
pnpm --filter @workspace/db run migrate
SEED_ADMIN_PASSWORD=... pnpm --filter @workspace/api-server run seed

# Run
pnpm --filter @workspace/api-server run dev   # API on $PORT
pnpm --filter @workspace/sakan run dev        # Expo Go app
```

## Useful commands

| Command | Description |
|---|---|
| `pnpm run typecheck` | Typecheck all packages |
| `pnpm run build` | Typecheck and build everything |
| `pnpm --filter @workspace/api-spec run codegen` | Regenerate API client and Zod schemas |
| `pnpm --filter @workspace/db run generate` | Generate a Drizzle migration from the schema |

## Status

Phase 1 is complete: email/password accounts for students and owners, university selection, editable profiles, and the five-tab app shell. Listings, roommate matching, messaging, and the AI assistant are planned for later phases.
