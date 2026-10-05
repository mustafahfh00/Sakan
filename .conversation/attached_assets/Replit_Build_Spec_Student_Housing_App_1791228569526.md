# Build Spec for Replit Agent — "Sakan" Student Housing & Roommate Finder (Sulaimani)

> **How to use this file**
> 1. Create a new Replit project and choose **Mobile App** (Expo / React Native).
> 2. Attach this whole file to the Agent chat and paste the **Kickoff Prompt** (Part A).
> 3. Build in phases. After each phase works in Expo Go on your Android phone, paste the next **Phase Prompt** (Part C). Don't ask for everything in one message — the Agent does much better phase by phase.
> 4. "Sakan" is a placeholder name — replace it with your app's name everywhere.

---

## PART A — Kickoff Prompt (paste this first)

```
I'm attaching a full product spec (Replit_Build_Spec_Student_Housing_App.md). Read all of it before writing code.

We are building an Android-first mobile app (Expo + React Native + TypeScript) with a Node.js/Express + PostgreSQL backend hosted on Replit. It is a student housing and roommate finder for university students in Sulaimani, Kurdistan Region, Iraq.

Rules for you:
- Follow the tech stack in Section 2 exactly. Only use libraries that work in Expo Go (no custom native modules).
- Build ONLY Phase 1 now (Section 9). Stop when Phase 1 is done and tell me how to test it on my Android phone with Expo Go.
- Use the database schema in Section 5 as the source of truth. Use Drizzle ORM with migrations.
- Keep frontend and backend in one repo: /app (Expo) and /server (Express). Shared TypeScript types in /shared.
- All API keys go in Replit Secrets, never in code.
- Write clean, modular code: one folder per feature (auth, listings, roommates, chat, ai, admin).
- Seed the database with realistic sample data (Section 8) so I can test immediately.
```

---

## PART B — Full Product Specification

### 1. Product Summary

A mobile app where university students in Sulaimani can:
- find apartments/rooms for rent,
- find compatible roommates,
- message owners and other students inside the app,
- ask an AI assistant in plain language ("2-bedroom near AUIS under 400,000 IQD for 2 people"),
- see listings on a map with distance to their university.

Property owners can post listings. An admin moderates reported users and listings.

**Primary platform:** Android (phones, Android 8.0+). The code is Expo, so iOS/web also work later at no extra cost.

### 2. Tech Stack (mandatory)

| Layer | Technology | Why |
|---|---|---|
| Mobile app | **Expo SDK (latest) + React Native + TypeScript**, **Expo Router** (file-based navigation) | Native Android app; Replit's mobile builder is built on Expo; preview instantly with Expo Go |
| UI | **NativeWind** (Tailwind for React Native) + **react-native-reanimated** | Fast consistent styling; matches the Tailwind in our proposal |
| Data fetching | **TanStack Query** | Caching, loading/error states, pull-to-refresh |
| Forms & validation | **react-hook-form + Zod** (Zod schemas shared with backend) | Same validation rules on app and server |
| Local secure storage | **expo-secure-store** | Store the JWT token securely |
| Images | **expo-image-picker** + **expo-image-manipulator** (compress before upload) + **expo-image** (display/caching) | Listing and profile photos |
| Location & maps | **react-native-maps** (Google provider on Android) + **expo-location** | Map of listings, pick location when posting, distance to university |
| Translations | **i18next + react-i18next + expo-localization** | English, Kurdish (Sorani), Arabic — with RTL support |
| Backend | **Node.js + Express + TypeScript** | REST API, auth, search, business logic |
| Real-time chat | **Socket.IO** (server + client) | Live messaging and unread counts |
| Database | **PostgreSQL** (Replit's built-in database) + **Drizzle ORM** | Relational data (users ↔ listings ↔ messages ↔ reports); safe migrations |
| File storage | **Replit Object Storage** | Listing/profile photos (store only URLs in Postgres) |
| Auth | Email + password, **bcrypt** hashing, **JWT** access token (7 days) | Simple, works in mobile, no third-party dependency |
| AI assistant | **OpenAI API** via Replit AI Integrations or `OPENAI_API_KEY` secret, using **structured outputs / function calling** | Turns plain-language requests into search filters (no LangChain needed) |
| Security | **helmet**, **express-rate-limit**, **cors**, Zod validation on every endpoint | Protect users' data |
| Push notifications | **expo-notifications** (Expo Push Service) | New message alerts |
| Testing | **Jest** + **Supertest** (backend), **React Native Testing Library** (key screens) | Test as we build (Agile) |
| Hosting | **Replit Deployments** (Autoscale or Reserved VM — Reserved VM preferred because of Socket.IO) | Always-on API |

**Do NOT use:** Firebase, MongoDB, LangChain, Redux, or any library that needs a custom native build.

### 3. User Roles

| Role | Can do |
|---|---|
| **Student** | Everything below: search, save favorites, roommate profile, chat, AI assistant, report, and post a room (e.g., a student with a free room in their apartment) |
| **Owner** | Post/manage listings, reply to messages, mark listing as rented |
| **Admin** | Review reports, hide/remove listings, ban/unban users, manage universities list, view basic stats |

A user picks Student or Owner at sign-up. Admin is set directly in the database (seed one admin account).

### 4. Functional Requirements

#### FR1 — Accounts & Profiles
- Register with: full name, email, phone (Iraqi format +964 7XX XXX XXXX), password (min 8 chars), role, gender (male/female), university (students only, from a dropdown).
- Login, logout, "forgot password" (email a 6-digit code — if email sending isn't set up, show the code in server logs for dev).
- Edit profile: photo, name, phone, university, preferred language, short bio.
- Privacy toggle: **"Show my phone number to others"** (default OFF — contact happens via in-app chat).
- Delete account (removes personal data, keeps anonymized reports).

#### FR2 — Listings (Apartments & Rooms)
Fields:
- Type: `apartment` (whole place) | `private_room` | `shared_room`
- Title, description
- Monthly rent + currency (**IQD default**, USD option)
- Bills included? (electricity/generator/water/internet — checkboxes; generator ("moldah") is important in Iraq)
- Deposit amount (optional)
- Bedrooms, bathrooms, floor, furnished (yes/no/partially)
- Max occupants, gender preference for tenants (male / female / any)
- Neighborhood (dropdown of Sulaimani neighborhoods, Section 8) + address text
- Map pin (lat/lng) — owner taps on map or uses current location
- Location privacy: "show exact location" or "show approximate area only" (approximate = offset pin ~300 m and show a circle)
- Amenities: AC, heating, washing machine, kitchen, parking, elevator, internet, balcony, security
- Available from (date)
- 1–10 photos (compressed to max 1280 px, JPEG ~0.7 quality)
- Status: `active` | `rented` | `hidden` | `removed`

Rules:
- Owners can create, edit, mark as rented, or delete their listings.
- **Freshness:** a listing auto-hides 30 days after `last_confirmed_at`. Owner gets a notification 3 days before, with a one-tap "Still available" button. Show a "Confirmed X days ago" badge on each listing. (This solves the "outdated social-media posts" problem from our proposal.)

#### FR3 — Search, Filters & Map
- Home tab shows listings as a list (card with photo, price, type, neighborhood, distance to the user's university) with a toggle to **Map view**.
- Filters: price min/max, type, bedrooms, furnished, gender preference, neighborhood(s), max distance from a selected university (km), bills included, amenities, available-from date.
- Sort: newest, price low→high, price high→low, closest to my university.
- Text search on title/description/neighborhood.
- Distance calculated server-side with the Haversine formula (no PostGIS needed).
- Pagination (20 per page, infinite scroll).
- Listing detail screen: photo gallery, all details, map, distance to each university, owner card, "Message owner", "Save", "Report", "Share".
- Favorites: save/unsave, Favorites screen.
- Saved searches (optional, Phase 7): notify when a new listing matches.

#### FR4 — Roommate Finder
Roommate profile (students only, can be turned on/off with "I'm looking for a roommate"):
- Situation: `have_place` (I have an apartment and need roommates) or `need_place` (looking to rent together)
- Budget range (IQD), preferred neighborhoods, move-in date, number of roommates wanted
- Lifestyle (each a simple choice): sleep schedule (early/late/flexible), cleanliness (1–5), smoking (no / outside only / yes), guests (rarely / sometimes / often), noise while studying (need quiet / don't mind), cooking (often / sometimes / rarely), pets (no / ok)
- Short bio, interests (tags)

Matching:
- **Only show same-gender roommate profiles** (cultural norm in Kurdistan; not configurable).
- Compatibility score 0–100%, computed on the server:
  - Budget overlap — 25 pts (full overlap = 25, partial proportional, none = 0)
  - Preferred area overlap — 15 pts
  - Same university — 10 pts
  - Move-in date within 30 days of each other — 10 pts
  - Sleep schedule match — 10 pts (flexible matches anything = 7)
  - Cleanliness difference — 10 pts (10 − 2.5 × |difference|, min 0)
  - Smoking compatible — 10 pts (non-smoker vs smoker = 0)
  - Guests, noise, cooking, pets — 10 pts total
- Show matches sorted by score, with a breakdown ("Budget ✓, Sleep ✓, Smoking ✗").
- Filters: university, budget, situation, min score.
- Button "Message" opens a chat.

#### FR5 — In-App Messaging
- One-to-one conversations, started from a listing ("about: <listing title>" shown at top) or a roommate profile.
- Real-time with Socket.IO; messages also saved in Postgres; fall back to polling every 10 s if socket disconnects.
- Text messages + send a photo (optional) + "share listing" card.
- Unread badge on Chats tab, read receipts (seen/unseen), timestamps.
- Push notification on new message (expo-notifications) when app is in background.
- Block user (they can't message you anymore) and Report conversation.
- Basic content safety: limit 2,000 chars per message; rate limit 30 messages/minute.

#### FR6 — AI Housing Assistant
- A chat-style screen ("Ask Sakan AI") where the student types in English, Kurdish, or Arabic.
- **How it works (server-side only — the app never calls OpenAI directly):**
  1. `POST /api/ai/search` with the user's message (+ previous 5 turns for context).
  2. Server calls OpenAI with **function calling / structured output** to extract a JSON filter object matching our search filters, e.g.
     `{ "type": "apartment", "maxPrice": 400000, "currency": "IQD", "bedroomsMin": 2, "university": "AUIS", "maxDistanceKm": 3, "occupants": 2, "furnished": true }`.
     The system prompt includes the list of valid universities, neighborhoods, and enum values so the model maps "near AUIS" correctly.
  3. Server validates the JSON with Zod, then runs the **normal search query** against Postgres.
  4. Server sends the top 5 results back to the model to write a short, friendly reply that **only mentions the listings returned** (never invent listings, prices, or addresses).
  5. App shows the reply + tappable listing cards + the detected filters as chips the user can edit ("Open in full search").
- If nothing matches, suggest relaxing one filter ("No 2-bedrooms under 400k; there are 4 under 500k — show them?").
- Also allow: "find me a roommate who doesn't smoke and goes to UoS" → maps to roommate search.
- Use a small/cheap OpenAI model; temperature 0.2 for extraction.
- Rate limit: 20 AI requests per user per day. Log queries (without personal data) for improving the system.
- **If the AI fails or the key is missing, the rest of the app must work normally** — show "Assistant unavailable, use search" (matches our risk mitigation).

#### FR7 — Reporting & Admin
- Users can report a listing, a user, or a message. Reasons: fake/scam, already rented, wrong price/info, inappropriate content, harassment, other (+ optional details).
- A listing with 3+ open reports is automatically hidden until an admin reviews it.
- **Admin screens inside the app** (only visible to role = admin):
  - Reports queue (open / resolved), view the reported item, actions: dismiss, hide listing, remove listing, warn user, ban user.
  - Users list with search, ban/unban.
  - Universities & neighborhoods management (name + lat/lng).
  - Dashboard: number of users, active listings, roommate profiles, messages this week, open reports.
- All admin actions saved in an `admin_actions` audit log.

#### FR8 — Feedback (from our proposal's objectives)
- "Send feedback" screen in Settings: rating 1–5 + text. Saved in a `feedback` table and visible to admin.

### 5. Database Schema (PostgreSQL / Drizzle)

```
users(id uuid pk, role enum[student,owner,admin], full_name, email unique, phone, phone_visible bool default false,
      password_hash, gender enum[male,female], university_id fk null, avatar_url, bio, language enum[en,ckb,ar] default en,
      expo_push_token, is_banned bool default false, created_at, updated_at)

universities(id pk, name_en, name_ckb, name_ar, short_name, lat numeric, lng numeric)

neighborhoods(id pk, name_en, name_ckb, name_ar, lat, lng)

listings(id uuid pk, owner_id fk users, type enum[apartment,private_room,shared_room], title, description,
         rent_amount int, currency enum[IQD,USD], bills_included text[], deposit int null,
         bedrooms int, bathrooms int, floor int null, furnished enum[yes,no,partial],
         max_occupants int, gender_preference enum[male,female,any], neighborhood_id fk, address_text,
         lat numeric, lng numeric, show_exact_location bool, amenities text[], available_from date,
         status enum[active,rented,hidden,removed] default active, last_confirmed_at timestamptz,
         view_count int default 0, created_at, updated_at)
  index on (status, rent_amount), (neighborhood_id), (lat, lng)

listing_photos(id pk, listing_id fk cascade, url, sort_order int)

favorites(user_id fk, listing_id fk, created_at, pk(user_id, listing_id))

roommate_profiles(user_id pk fk, is_active bool, situation enum[have_place,need_place], budget_min int, budget_max int,
                  preferred_neighborhood_ids int[], move_in_date date, roommates_wanted int,
                  sleep_schedule enum[early,late,flexible], cleanliness int(1-5), smoking enum[no,outside,yes],
                  guests enum[rarely,sometimes,often], study_noise enum[quiet,dont_mind],
                  cooking enum[often,sometimes,rarely], pets enum[no,ok], interests text[], bio, linked_listing_id fk null, updated_at)

conversations(id uuid pk, listing_id fk null, created_at, last_message_at)
conversation_participants(conversation_id fk, user_id fk, last_read_at, pk(conversation_id,user_id))
messages(id uuid pk, conversation_id fk, sender_id fk, body text, image_url null, shared_listing_id null, created_at)
blocks(blocker_id fk, blocked_id fk, pk(blocker_id, blocked_id))

reports(id pk, reporter_id fk, target_type enum[listing,user,message], target_id, reason enum, details,
        status enum[open,resolved,dismissed], resolved_by fk null, created_at, resolved_at)

admin_actions(id pk, admin_id fk, action, target_type, target_id, note, created_at)
feedback(id pk, user_id fk, rating int, text, created_at)
ai_queries(id pk, user_id fk, query_text, extracted_filters jsonb, result_count int, created_at)
password_resets(id pk, user_id fk, code_hash, expires_at, used bool)
```

### 6. REST API (all under `/api`, JSON, JWT in `Authorization: Bearer`)

```
POST   /auth/register | /auth/login | /auth/forgot | /auth/reset
GET    /me            PATCH /me        DELETE /me        POST /me/push-token

GET    /universities  GET /neighborhoods

GET    /listings?filters…&sort&page      GET /listings/:id
POST   /listings      PATCH /listings/:id     DELETE /listings/:id
POST   /listings/:id/confirm   (still available)   POST /listings/:id/photos (upload)
GET    /me/listings

GET    /favorites     POST /favorites/:listingId     DELETE /favorites/:listingId

GET    /roommates/me  PUT /roommates/me
GET    /roommates/matches?filters…   GET /roommates/:userId

GET    /conversations   POST /conversations {otherUserId, listingId?}
GET    /conversations/:id/messages?before=   POST /conversations/:id/messages
POST   /conversations/:id/read     POST /blocks/:userId   DELETE /blocks/:userId

POST   /ai/search  {message, history[]}

POST   /reports
GET    /admin/reports   PATCH /admin/reports/:id   GET /admin/users   PATCH /admin/users/:id
GET    /admin/stats     CRUD /admin/universities, /admin/neighborhoods   GET /admin/feedback
POST   /feedback
```

Socket.IO events: `message:new`, `message:read`, `typing` — socket authenticated with the same JWT.

Every endpoint: Zod validation, consistent error format `{ error: { code, message } }`, ownership checks (users can only edit their own data), admin routes check role.

### 7. Screens & Navigation (Expo Router)

**Bottom tabs:** Home (Search) · Roommates · AI Assistant · Chats · Profile

```
(auth)/welcome, login, register, forgot-password, choose-language
(tabs)/index            → listing list + map toggle + filter button
(tabs)/roommates        → matches list (or "create your roommate profile" prompt)
(tabs)/assistant        → AI chat
(tabs)/chats            → conversation list with unread badges
(tabs)/profile          → my info, my listings, favorites, roommate profile, settings, admin (if admin)
listing/[id]            → detail
listing/new, listing/[id]/edit   → multi-step form: basics → price → details → location (map) → photos → review
filters                 → modal
roommate/[userId]       → profile + compatibility breakdown
roommate/edit           → roommate questionnaire (step-by-step, one question per screen)
chat/[conversationId]
favorites, my-listings, settings, feedback, report (modal)
admin/index, admin/reports, admin/users, admin/places, admin/feedback
```

**Design guidelines**
- Clean, modern, friendly. Primary color deep blue `#0B3C6E`, accent warm gold `#D4A64A`, light background `#F7F8FA`, plus a dark mode.
- Large touch targets (min 44 px), readable fonts (system font; use "Noto Sans Arabic" / "Noto Kufi Arabic" for Kurdish & Arabic via expo-font).
- **RTL:** when language is Kurdish or Arabic, enable `I18nManager.forceRTL(true)` and reload; all layouts must use `start/end` not `left/right`.
- Prices formatted with thousands separators: "350,000 IQD / month".
- Empty states, loading skeletons, error states with retry on every screen.
- Works on small phones (360 dp width) and on slow 3G/4G: compressed images, pagination, cached queries.

### 8. Seed Data

**Universities in Sulaimani** (admin can edit coordinates later — **verify all coordinates on Google Maps before the demo**):
- American University of Iraq, Sulaimani (AUIS)
- University of Sulaimani (UoS)
- Sulaimani Polytechnic University (SPU)
- Komar University of Science and Technology (KUST)
- University of Human Development (UHD)
- Cihan University – Sulaimaniya

**Neighborhoods** (sample — expand later): Salim Street, Raparin, Bakhtiari, Azadi, Sarchinar, Kani Askan, Shorish, Ibrahim Pasha, Tooi Malik, Qularaisi, Rizgari, Zargata, Goizha, Hawari Shar, Kurdsat, German Village, Sarwari.

**Sample content:** 1 admin, 5 owners, 15 students (mix of genders and universities), 25 listings with realistic IQD rents (150,000–900,000 IQD/month), placeholder photos, 12 roommate profiles, 3 conversations, 2 open reports.

Admin login for dev: `admin@sakan.app` / password from Replit Secret `SEED_ADMIN_PASSWORD`.

### 9. Build Phases (Agile — one phase per Agent session)

| Phase | Scope | Done when… |
|---|---|---|
| **1** | Project setup (/app, /server, /shared), DB + Drizzle migrations + seed, auth (register/login/JWT), profile screen, tab navigation shell, i18n setup (English first) | I can register and log in on my Android phone via Expo Go |
| **2** | Listings CRUD, photo upload to Object Storage, search + filters + sort + pagination, listing detail, favorites | I can post a listing with photos and find it with filters |
| **3** | Map view, location picker, distance to universities, approximate-location mode, freshness / "still available" | Listings show on a map with correct distances |
| **4** | Roommate profile questionnaire, compatibility scoring, matches screen | Two seed students see each other with a score breakdown |
| **5** | Messaging (Socket.IO + Postgres), unread badges, push notifications, block | Two phones can chat in real time |
| **6** | AI assistant (Section FR6), with graceful fallback | Plain-language request returns real matching listings |
| **7** | Reports, auto-hide, admin screens, audit log, feedback | Admin can review a report and remove a listing |
| **8** | Kurdish + Arabic translations, RTL, dark mode, polish, tests, deploy backend | Full app works in all 3 languages; backend deployed on Replit |

### 10. Non-Functional Requirements

- **Usability:** any core task (search, post listing, message) in ≤ 3 taps from the home screen; onboarding ≤ 1 minute.
- **Performance:** API responses < 500 ms for search with 1,000 listings; app cold start < 3 s on a mid-range Android phone; images lazy-loaded.
- **Security & privacy:** bcrypt passwords, JWT, HTTPS only, rate limiting (login: 5 attempts / 15 min), input validation, no phone/email shown unless the user allows it, users only access their own conversations.
- **Data integrity:** foreign keys, enums, NOT NULL constraints, transactions for multi-table writes, validation on app and server.
- **Maintainability:** feature folders, shared types, ESLint + Prettier, `.env.example`, README with setup steps.
- **Reliability:** AI and maps failures must not break the app; global error boundary in the app.
- **Localization:** English, Kurdish (Sorani), Arabic; RTL; IQD currency.

### 11. Secrets (Replit → Secrets)

`DATABASE_URL` (auto), `JWT_SECRET`, `OPENAI_API_KEY` (or Replit AI Integrations), `GOOGLE_MAPS_ANDROID_API_KEY`, `SEED_ADMIN_PASSWORD`, `EXPO_PUBLIC_API_URL` (the deployed backend URL).

---

## PART C — Phase Prompts (paste one at a time)

**Phase 2**
```
Phase 1 works. Now build Phase 2 from the spec: listings CRUD (multi-step form), photo upload to Replit Object Storage with client-side compression, search with all filters/sorting/pagination from FR3, listing detail screen, and favorites. Add Jest + Supertest tests for the listings endpoints. Stop when done and tell me how to test.
```

**Phase 3**
```
Build Phase 3: map view toggle on Home using react-native-maps (Google provider on Android), location picker in the listing form, Haversine distance to each university, approximate-location mode, and listing freshness (30-day auto-hide, "Still available" button, "Confirmed X days ago" badge, scheduled job on the server). Stop when done.
```

**Phase 4**
```
Build Phase 4: roommate profile questionnaire (one question per screen), same-gender-only matching, the compatibility score exactly as defined in FR4 (put the scoring function in /shared with unit tests), matches list with filters and score breakdown. Stop when done.
```

**Phase 5**
```
Build Phase 5: real-time messaging with Socket.IO (JWT-authenticated sockets) saved to Postgres, conversation list with unread badges, read receipts, polling fallback, push notifications via expo-notifications, block user, message rate limits. Stop when done and tell me how to test with two devices.
```

**Phase 6**
```
Build Phase 6: the AI assistant exactly as described in FR6 — server-side OpenAI function calling to extract filters, Zod validation, run the normal search query, grounded reply that only mentions returned listings, editable filter chips, roommate-search intent, 20 requests/day limit, and graceful fallback when AI is unavailable. Add tests with a mocked OpenAI client. Stop when done.
```

**Phase 7**
```
Build Phase 7: reporting (listings, users, messages), auto-hide at 3 open reports, admin-only screens (reports queue, users, universities/neighborhoods, stats dashboard, feedback), admin audit log, and the feedback screen. Stop when done.
```

**Phase 8**
```
Build Phase 8: full Kurdish (Sorani) and Arabic translations for every string, RTL layout support, dark mode, loading skeletons/empty/error states everywhere, a global error boundary, ESLint/Prettier, a README, and deploy the backend with Replit Deployments (Reserved VM). Then update EXPO_PUBLIC_API_URL to the deployed URL. Give me a final checklist of anything not finished.
```

**If something breaks**
```
<Describe what you did, what you expected, what happened, and paste the error.> Fix only this issue without changing unrelated code, then explain the cause in one paragraph.
```

---

## PART D — Getting the Android APK (important)

Replit can build and preview the Android app (Expo Go on your phone, or its Android emulator), but **Replit does not currently publish to Google Play or build the APK itself**. To get an installable APK for your demo:

1. In Replit, connect the project to **GitHub** (Git pane → push).
2. On your laptop: `git clone <repo>` → `cd app` → `npm install`.
3. `npm install -g eas-cli` → `eas login` (free Expo account).
4. Make sure `app.json` has `android.package` (e.g. `com.yourteam.sakan`) and the Google Maps key under `android.config.googleMaps.apiKey`.
5. Add an `eas.json` with a `preview` profile using `"android": { "buildType": "apk" }`.
6. Run `eas build -p android --profile preview` → download the `.apk` from the link and install it on any Android phone.

The backend stays on Replit Deployments; the APK talks to it via `EXPO_PUBLIC_API_URL`.

---

## PART E — Updated Software Requirements (for the proposal, Section 6.1)

| Category | Software / Tool | Purpose |
|---|---|---|
| Mobile Frontend | React Native with Expo (SDK latest), TypeScript, Expo Router, NativeWind (Tailwind CSS) | Build a native Android app (iOS-ready) with a responsive, accessible UI |
| State & Forms | TanStack Query, React Hook Form, Zod | Server data caching, form handling, and shared validation between app and server |
| Backend Framework | Node.js with Express.js (TypeScript) | RESTful APIs, authentication, search filtering, matching, and business logic |
| Real-Time Messaging | Socket.IO, Expo Notifications | Live in-app chat and push notifications for new messages |
| Database | PostgreSQL with Drizzle ORM | Reliable relational storage for users, listings, roommate profiles, messages, and reports |
| File Storage | Replit Object Storage | Store listing and profile photos |
| Authentication & Security | bcrypt, JSON Web Tokens (JWT), Helmet, express-rate-limit | Secure login, password hashing, and protection against abuse |
| AI Integration | OpenAI API (function calling / structured outputs) | Convert students' natural-language requests (English, Kurdish, Arabic) into search filters over listings already in the system |
| Mapping Service | Google Maps SDK via react-native-maps, Expo Location | Interactive map of rentals and distance to universities in Sulaimani |
| Localization | i18next, Expo Localization | English, Kurdish (Sorani), and Arabic with right-to-left support |
| Development & Hosting | Replit (Agent, Workspace, Deployments), Git & GitHub | AI-assisted development, version control, and cloud hosting of the backend |
| Build & Testing | Expo Go, Expo EAS Build, Jest, Supertest | Test on real Android devices, produce the APK, and run automated tests |
| Design & Prototyping | Figma | Wireframes and UI prototypes before coding |

*Hardware note:* "Cloud Hosting Infrastructure" can change from Google Cloud to **Replit Deployments** (managed cloud hosting) to keep everything in one platform.
