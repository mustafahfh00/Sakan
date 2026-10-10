# Sakan

An Android-first student housing and roommate finder for university students in Sulaimani, Kurdistan Region of Iraq.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the FastAPI server (port 8080, auto-reload; creates `.venv` on first run)
- `pnpm --filter @workspace/api-server run migrate` — apply Alembic migrations to the database
- `pnpm --filter @workspace/api-server run migration:new "describe change"` — generate a migration from `app/models.py`
- `pnpm --filter @workspace/api-server run seed` — seed the development database (requires `SEED_ADMIN_PASSWORD`)
- `pnpm --filter @workspace/api-server run test` — run the API tests (needs a Postgres database ending in `_test`, set `TEST_DATABASE_URL`)
- `pnpm --filter @workspace/sakan run dev` — start the Expo Go mobile app
- `pnpm run typecheck` — typecheck the TypeScript packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- Required env: `DATABASE_URL` — Postgres connection string
- JWT signing uses `JWT_SECRET`, falling back to Replit's existing `SESSION_SECRET`
- Optional env: `OPENAI_API_KEY` (+ `OPENAI_MODEL`) for the AI assistant; `EXPO_PUBLIC_API_URL` points the app at a local API
- Deployment outside Replit (Render / Cloud Run / APK): see `docs/DEPLOYMENT.md`

## Stack

- API: Python 3.12, FastAPI, Uvicorn, Pydantic v2
- DB: PostgreSQL + SQLAlchemy 2 (async, psycopg 3) + Alembic migrations
- Mobile: pnpm workspaces, Node.js 24, TypeScript 5.9, Expo
- Validation: Pydantic on the server, Zod (`zod/v4`) in the app — same rules on both sides
- API codegen: Orval (from OpenAPI spec)

## Where things live

- Mobile app: `artifacts/sakan` (Expo Router, TypeScript, NativeWind)
- FastAPI app: `artifacts/api-server/app` (routers in `app/routers`, tables in `app/models.py`)
- Migrations: `artifacts/api-server/migrations/versions`
- API tests: `artifacts/api-server/tests` (incl. a contract test against the OpenAPI spec)
- Shared API contract: `lib/api-spec/openapi.yaml`
- App-side auth validation: `lib/api-zod/src/auth.ts` (mirrored in `app/schemas.py`)

## Architecture decisions

- `lib/api-spec/openapi.yaml` stays the source of truth for the mobile client. `tests/test_contract.py` fails if FastAPI drifts from it.
- Development and production auth use the same JWT contract (HS256, `sub` = user id, 7 days); `JWT_SECRET` takes precedence over `SESSION_SECRET`. Tokens and bcrypt hashes from the old Express server still work.
- Passwords are cut to 72 bytes before bcrypt, matching the old bcryptjs behaviour (keeps existing hashes valid).
- Listing photos are stored in Postgres (`uploaded_photos`) and served at `/api/photos/{id}`; listings only keep the URL, so moving to object storage later only changes the upload endpoint.
- Listings are never hard-deleted: "delete" sets status `removed` so reports and chats about them keep working. Admins can still open removed listings.
- Exact coordinates are shown to other users only when `showExactLocation` is on; otherwise the neighborhood centre is returned (`location.approximate`).
- Phase 1 creates the full database schema and development fixtures, while the mobile tabs for later phases remain informational shells.

## Product

Phase 1 provides email/password student and owner accounts, university selection, an editable profile, and a five-tab mobile navigation shell.

Phase 2 adds listings: any signed-in user can post, edit, hide, mark rented, confirm ("still available") and remove listings with photos; students search with filters (type, rent, bedrooms, furnishing, gender, neighborhood, distance to their university, availability) and sort by price, newest, distance or freshness.

Later phases add: roommate profiles with explained compatibility matching (`app/matching.py`, same-gender only), one-to-one messaging with blocking, reports and an admin moderation dashboard, user feedback, "recommended for you" listings, Leaflet/OpenStreetMap maps, and the AI housing assistant (`app/assistant.py`: OpenAI when `OPENAI_API_KEY` is set, a rule-based parser otherwise).

## User preferences

- Build one phase from the attached Sakan spec at a time; stop at the requested phase.
- Keep secrets in Replit Secrets and only use Expo Go-compatible mobile libraries.

## Gotchas

- Generate and apply Alembic migrations explicitly; do not add DDL to API startup.
- A database created by the old Drizzle setup already has the full schema: run `.venv/bin/alembic stamp 0001` once instead of `migrate`.
- When you change an endpoint, update `openapi.yaml` and `app/schemas.py` together, then run codegen.
- Orval (codegen) and Expo SDK 57 need Node 20+.
- Expo Router's typed routes (`.expo/types/router.d.ts`) only update when Expo starts; start the app once after adding a screen, or the typecheck rejects the new path.
- Chat updates by polling (4 s in an open chat, 10 s inbox, 30 s tab badge), not websockets.
- Orval's Zod output skips path-parameter schemas (`generate.param: false`) and the `photos` tag, to avoid name clashes and DOM types.
- Demo location coordinates are approximate seed values and must be checked in Google Maps before map/distance demos.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
- Interactive API docs: `/api/docs` on the running server
