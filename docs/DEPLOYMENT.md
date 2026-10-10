# Deploying Sakan

The API is a Docker image (`artifacts/api-server/Dockerfile`), so it runs on any
host the proposal mentions. The mobile app is built with Expo EAS into an
Android APK that points at the deployed API.

| Piece | Option A (simplest) | Option B (proposal: Google Cloud) |
|---|---|---|
| API | Render web service (Docker) | Cloud Run |
| Database | Render PostgreSQL | Cloud SQL for PostgreSQL |
| Android app | EAS Build → APK | EAS Build → APK |

## Environment variables (API)

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | `postgres://` or `postgresql://` URL |
| `JWT_SECRET` | yes | 32+ random characters. Changing it signs everyone out. |
| `RUN_MIGRATIONS` | no | `1` runs `alembic upgrade head` before start (single instance only) |
| `OPENAI_API_KEY` | no | Enables the OpenAI-powered assistant; without it the built-in parser is used |
| `OPENAI_MODEL` | no | Defaults to `gpt-4o-mini` |
| `LOG_LEVEL` | no | `info` by default |
| `PORT` | no | Set by the host; defaults to 8080 |

## Option A: Render

1. Push the repository to GitHub.
2. Render dashboard → **New → Blueprint** → choose the repository. `render.yaml`
   creates the `sakan-db` database and the `sakan-api` service, generates
   `JWT_SECRET`, and runs migrations on start.
3. Optionally add `OPENAI_API_KEY` in the service's Environment tab.
4. Check `https://<service>.onrender.com/api/healthz` returns `{"status":"ok"}`.
5. Seed demo data once (Render shell): `SEED_ADMIN_PASSWORD=... python -m app.seed`.

Free Render services sleep after inactivity; the first request then takes ~30 s.

## Option B: Google Cloud Run + Cloud SQL

```bash
gcloud sql instances create sakan-db --database-version=POSTGRES_16 --tier=db-f1-micro --region=europe-west3
gcloud sql databases create sakan --instance=sakan-db
gcloud sql users create sakan --instance=sakan-db --password=CHANGE_ME

cd artifacts/api-server
gcloud run deploy sakan-api --source . --region=europe-west3 --allow-unauthenticated \
  --add-cloudsql-instances=PROJECT:europe-west3:sakan-db \
  --set-env-vars="RUN_MIGRATIONS=1,DATABASE_URL=postgresql://sakan:CHANGE_ME@/sakan?host=/cloudsql/PROJECT:europe-west3:sakan-db" \
  --set-secrets="JWT_SECRET=sakan-jwt-secret:latest"
```

If Cloud Run scales to several instances, set `RUN_MIGRATIONS=0` and run
`alembic upgrade head` once per deploy instead (e.g. a Cloud Run job).

## Existing database created by the old Express/Drizzle server

It already has the schema of migration `0001`. Mark it once, then upgrade:

```bash
alembic stamp 0001
alembic upgrade head
```

## Android app (APK)

1. `npm i -g eas-cli` and `eas login` (free Expo account).
2. In `artifacts/sakan/eas.json`, set `EXPO_PUBLIC_API_URL` to your API URL.
3. `cd artifacts/sakan && eas build --platform android --profile preview`
4. Install the APK from the link EAS gives you.

The map (Leaflet + OpenStreetMap) and the assistant need no extra keys.
