# Sakan

An Android-first student housing and roommate finder for university students in Sulaimani, Kurdistan Region of Iraq.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm --filter @workspace/api-server run seed` — seed the development PostgreSQL database (requires `SEED_ADMIN_PASSWORD`)
- `pnpm --filter @workspace/db run generate` — generate Drizzle migrations from the shared schema
- `pnpm --filter @workspace/db run migrate` — apply generated migrations to the development database
- `pnpm --filter @workspace/sakan run dev` — start the Expo Go mobile app
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string
- JWT signing uses `JWT_SECRET`, falling back to Replit's existing `SESSION_SECRET`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- Mobile app: `artifacts/sakan` (Expo Router, TypeScript, NativeWind)
- Express API: `artifacts/api-server/src/features`
- Shared Drizzle schema: `lib/db/src/schema`
- Shared API contract: `lib/api-spec/openapi.yaml`
- Shared auth validation: `lib/api-zod/src/auth.ts`

## Architecture decisions

- Development and production auth use the same JWT contract; `JWT_SECRET` takes precedence over the available `SESSION_SECRET`.
- Phase 1 creates the full database schema and development fixtures, while the mobile tabs for later phases remain informational shells.

## Product

Phase 1 provides email/password student and owner accounts, university selection, an editable profile, and a five-tab mobile navigation shell. Listings, roommate matching, AI, and messaging are deferred.

## User preferences

- Build one phase from the attached Sakan spec at a time; stop at the requested phase.
- Keep secrets in Replit Secrets and only use Expo Go-compatible mobile libraries.

## Gotchas

- Generate and apply Drizzle migrations explicitly; do not add DDL to API startup.
- Demo location coordinates are approximate seed values and must be checked in Google Maps before map/distance demos.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
