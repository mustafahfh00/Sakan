# Sakan

An Android-first student housing and roommate finder for university students in Sulaimani, Kurdistan Region of Iraq.
SE 491 capstone project, American University of Iraq, Sulaimani.

## Features

| Proposal requirement | What's in the app |
|---|---|
| Guided, guest-friendly UX | Home feed of every available home (no login needed), three tabs (Home · Find Apartment · Find Roommate) with step-by-step searches whose criteria never change the profile, a header with a Messages shortcut and a grouped ☰ menu, and sign-up only when an action needs it (see [docs/UX-REDESIGN.md](docs/UX-REDESIGN.md)) |
| 1. Accounts and profiles | Register / sign in as student or owner, editable profile, university, and a roommate profile (habits, plans, bio) |
| 2. Listings | Post, edit, hide, mark rented, confirm "still available" and remove apartments and rooms with photos and a map pin |
| 3. Search and filtering | Guided questions, then editable criteria chips; price, type, bedrooms, people, furnishing, amenities, gender, neighborhood, distance to a university; list or map view |
| 4. Roommate finder | Lifestyle profile and 0–100 compatibility matching that explains *why* two students match; each search sets its own budget, areas and "what matters" |
| 5. Messaging | One-to-one chats with owners and roommates, unread badges, shared listing cards, blocking |
| 6. AI housing assistant | Describe what you need in your own words; uses the OpenAI API when configured, a built-in parser otherwise |
| Recommendations | "Homes picked for you" at the top of Home: 4 quick questions, then homes ranked by budget, area, distance to your university, freshness and group size, with the reasons |
| Location | Leaflet/OpenStreetMap maps with distance to universities; exact address only if the owner allows it |
| Safety | Report listings, people or messages; admin dashboard to dismiss, remove, delete or ban; user feedback |

## Stack

- **Mobile:** Expo Router, React Native, NativeWind, TanStack Query (Android, iOS and web from one codebase)
- **API:** Python 3.12, FastAPI, Pydantic, JWT auth
- **Database:** PostgreSQL + SQLAlchemy 2 + Alembic
- **Contract:** OpenAPI spec → Orval-generated React Query hooks and Zod schemas
- **Maps:** Leaflet + OpenStreetMap · **AI:** OpenAI API (optional)

## Project structure

```
artifacts/
  sakan/             Expo mobile app
  api-server/        FastAPI backend
    app/             routes, models, schemas, matching, assistant
    migrations/      Alembic migrations
    tests/           pytest suite (incl. OpenAPI contract test)
lib/
  api-spec/          OpenAPI spec + Orval config
  api-zod/           Zod schemas used by the app's forms
  api-client-react/  Generated React Query client
docs/                Architecture diagrams, deployment guide, UX redesign notes
```

## Getting started

Requires Python 3.12, Node.js 20+, pnpm, and a PostgreSQL database.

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

# Mobile app (in a second terminal)
pnpm install
cd artifacts/sakan
EXPO_PUBLIC_API_URL=http://localhost:8080 pnpm exec expo start --web     # in the browser (shown in a phone frame; ?frame=0 to turn it off)
EXPO_PUBLIC_API_URL=http://<laptop-ip>:8080 pnpm exec expo start         # Expo Go on a phone (same Wi-Fi)
```

Optional: `export OPENAI_API_KEY=...` before starting the API to use OpenAI in the assistant.

## Useful commands

| Command | Description |
|---|---|
| `pnpm --filter @workspace/api-server run test` | Run the API tests (needs a `*_test` database, see `tests/conftest.py`) |
| `pnpm --filter @workspace/api-server run migration:new "add x"` | Generate an Alembic migration from `app/models.py` |
| `pnpm --filter @workspace/api-spec run codegen` | Regenerate the app's API client and Zod schemas |
| `pnpm run typecheck` | Typecheck the TypeScript packages |

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Render (`render.yaml`) or Google Cloud Run for the API, EAS Build for the Android APK.
