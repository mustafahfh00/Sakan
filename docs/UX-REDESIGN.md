# Sakan: UX redesign after the professor's feedback

The professor's feedback was that Sakan felt confusing and overwhelming. It showed a long list before knowing what the student wanted. Search preferences were tied to the profile. Visitors had to register before they could look around. This document records what was wrong in the code, how the journeys work now, what changed, and how it was tested.

The core idea: Sakan should feel like a guided service, not a database to figure out. A student opens the app, understands what it offers, answers a few questions and gets relevant results. They can search differently tomorrow without touching their profile, and explore before being asked to register.

---

## 1. The UX problems found in the code

| Problem | Where it was |
|---|---|
| **Registration wall.** Opening the app went straight to the login screen. Every layout redirected guests to login. | `app/index.tsx`, `app/(tabs)/_layout.tsx`, `app/(main)/_layout.tsx` |
| **Everything required a token on the server.** That included searching and viewing listings, so a guest mode was impossible without backend changes. | `routers/listings.py` (`CurrentUserId` on search and detail) |
| **The main search was hidden.** The Listings tab was not in the tab bar (`href: null`); it could only be reached from a link on Home. | `app/(tabs)/_layout.tsx` |
| **List-first search.** The Listings screen loaded every listing at once. All filters sat in one long sheet, and nothing asked what the student needed. | `app/(tabs)/listings.tsx`, `components/ListingFiltersSheet.tsx` |
| **Search preferences lived in the profile.** Roommate matching scored budget, area and situation from the saved roommate profile, so looking for something different meant editing the profile. The Profile tab labelled it "Roommate profile & preferences". | `matching.py`, `routers/roommates.py`, `app/(tabs)/profile.tsx` |
| **Roommate finder dead end.** Nothing was shown until a 17-field profile form was completed. | `app/(tabs)/roommates.tsx`, `app/(main)/roommates/profile.tsx` |
| **Home had no clear starting point.** It showed leftover development text ("PHASE 1", "Five spaces") and four equal-weight links. | `app/(tabs)/index.tsx` |
| **Five equal tabs, including a niche one.** The AI assistant had its own tab while the housing search had none. | `app/(tabs)/_layout.tsx` |
| **The web version looked like a stretched website.** | No device framing on web |

## 2. The new user journeys

### First-time guest
1. A **welcome screen** says "Find your next home or roommate in Sulaimani." and explains the two services: housing and roommates.
2. The visitor chooses **Explore as a guest**, **Create account** or **Log in**. The two service cards jump straight into the matching guided search.
3. The welcome screen is shown only once per device. After that the app opens on Home, as a guest or signed in.

### Housing search (guided)
**Home → "What are you looking for?" → Find a place to live**

| Step | Question | Options |
|---|---|---|
| 1 of 4 | What kind of place? | Apartment · Private room · Shared room · Any type |
| 2 of 4 | Where? | Anywhere · Near a university (which one + 1/2/5/10 km) · A specific neighborhood |
| 3 of 4 | Budget? | Ready-made ranges (IQD or USD) · "My usual budget" (labelled *From your profile*) · Custom range · No limit |
| 4 of 4 *(optional)* | Anything else? | Bedrooms · How many people · Furnishing · Move-in time · Must-have amenities · "Only places open to me" |

- Every step shows **Step X of 4** and a progress bar, with **Back**, **Skip** for optional questions, **✕** to leave, and one primary action: **Continue**, then **Show homes** on the last step.
- **Results** (the **Homes** tab) show the answers as chips at the top. Tap a chip to change just that answer (the step opens with **Update results**). Tap ✕ to drop it. **New search** starts over and **Clear all** shows everything. The **Filters** sheet still offers every option at once, now including keyword, location, amenities and number of people.
- **Empty results** offer one-tap "Without '…'" buttons, so students can relax a criterion instead of hitting a dead end.
- When distances come from the profile's university, the screen says so ("Distances are from AUIS (your university in your profile)").
- **Explore available housing** on Home still shows everything (with filters and the map) for people who prefer browsing.

### Roommate search (guided)
**Home → Find a roommate**

| Step | Question |
|---|---|
| 1 of 4 | Your housing situation: *I have a place and need someone* · *I'm looking for someone to find a place with* · *I'm flexible* |
| 2 of 4 | Budget per month (with "My usual budget" from the profile as a labelled shortcut) |
| 3 of 4 | Where: anywhere · specific neighborhoods · students at my university |
| 4 of 4 | What matters: smoking, sleep, tidiness, guests, quiet study, pets (each with "Doesn't matter") |

What the student sees next depends on who they are:
- **Guest.** How many students fit, as numbers only (nobody's profile is shown to visitors), plus an invitation to sign up to see who they are.
- **Student without a roommate profile.** The same numbers and one clear next step: create the roommate profile, which holds *their own* habits. Their search answers are kept.
- **Student with a profile.** Matches ranked best first, with the % score and the reasons, plus the same editable chips as housing. A note explains that scores compare *your habits* (from your profile) with each student, using *this search's* budget, area and priorities.

### Guest → registration
- Guests can browse listings, open listing pages, run both guided searches, see roommate counts and preview the AI assistant.
- When a guest tries something that needs an account, a friendly sheet explains why. For example, "Message owner" shows "Create an account to contact this property owner", with **Create a free account**, **I already have an account** and **Not now, keep browsing**.
- The login and sign-up screens repeat the reason and promise "You'll come right back to what you were doing".
- After signing in, the user returns to the same screen. The listing reloads with the member view (owner's full name, phone if shared, distance to their university). The search criteria are untouched because they live above the login screens.
- Screens that need an account (Chats, posting a listing, My listings, roommate profile, blocked people, feedback, admin) show the same explanation instead of silently redirecting.
- Signing out leaves the user in the app as a guest.

### Returning registered user
- Home greets them by name and keeps the three choices.
- **Pick up where you left off** returns to the last housing or roommate search, which is remembered on the device and never stored in the profile.
- Recommended homes appear for students, now labelled "Based on your roommate profile (budget and areas) and your university".

### Navigation
- **Tabs:** Home · Homes · Roommates · Chats · Profile. The housing search now has its own tab. The AI assistant is reached from Home ("Describe it in your own words") and from the Homes start screen, and has a back button.
- **Web:** on a laptop or desktop browser the app opens **inside a phone frame** at real phone size (390 × 844). It runs inside an iframe, so layouts, bottom sheets and scrolling behave exactly as on a phone. Phone browsers get the normal full-screen app. Add `?frame=0` to the address to turn the frame off.

## 3. Profile preferences vs search preferences

| | Profile (persistent, "about me") | Search (temporary, "what I want now") |
|---|---|---|
| Where it's edited | Profile tab → Roommate profile | Guided questions, result chips, Filters |
| Stored | Database (`roommate_profiles`) | Device only (`SearchContext`, AsyncStorage key `sakan_last_search_v1`) |
| Contents | Habits (sleep, tidiness, smoking, guests, study, cooking, pets), bio, interests, usual situation, budget and areas | Housing type, area or university, budget, bedrooms, amenities…; roommate situation, budget, areas, wanted traits |
| Used for | Describing you to others; your side of the compatibility score; offered as a labelled shortcut | Filtering and ranking this search only |

A search **never writes to the profile**. Profile values are only offered as shortcuts, always labelled "From your profile". This is checked by an automated test and by the browser test.

## 4. Backend, database and API contract changes

There are no database schema changes and no migrations.

| Change | Details |
|---|---|
| Optional authentication | New `optional_auth` / `OptionalUserId` dependency (`app/dependencies.py`). No token means a guest. A token that is present but invalid still returns **401**, so expired sessions aren't silently downgraded. Banned members still get **403**. |
| `GET /listings` is public | Guests always get **approximate** locations (the neighborhood centre), even if the owner shares the exact pin with members. |
| `GET /listings/{id}` is public | Guests see active listings only (hidden, removed or banned-owner listings return 404). They get the owner's **first name only**, **no phone number** and an **approximate location**. Guest views don't increase the view count. |
| New `amenities` filter | `GET /listings?amenities=AC&amenities=parking` returns listings that have **all** of them. |
| Search criteria for roommates | `GET /roommates` and `GET /roommates/{id}` accept `mySituation`, `budgetMin`, `budgetMax`, `areaIds[]`, `sameUniversity`, plus wanted traits `sleepSchedule`, `minCleanliness`, `smoking`, `guests`, `quietStudy` and `noPets`. They are never saved. |
| Matching (`app/matching.py`) | This search's budget, situation and areas replace the profile's for scoring. Wanted traits compare the other student with what was asked (not with your own habits), count **double**, and a clear clash is a **dealbreaker** that hides that student from the results (the detail page still opens and shows the clash). Your own lifestyle is still used for every trait you didn't ask about. With no criteria the score is identical to before. |
| New `GET /roommates/preview` (public) | Returns only `{activeStudents, matching}`. For signed-in students it counts only possible matches (same gender, not blocked). It applies the same dealbreaker rules as the real search, so the number a guest sees is the number they get after signing up (tested). |
| Still protected on the server | Posting, editing and removing listings; photo upload; recommendations; My listings; conversations and messages; reports; blocks; the AI assistant (which uses a paid OpenAI API); roommate search and profiles; admin. Covered by `test_protected_actions_still_require_sign_in`. |

`lib/api-spec/openapi.yaml` was updated (optional security on the public operations, new shared criteria parameters, `RoommatePreview`), and the React Query client and Zod schemas were regenerated with Orval.

## 5. Files changed

**Backend** (`artifacts/api-server`)
- `app/dependencies.py`: optional authentication for public endpoints.
- `app/routers/listings.py`, `app/listings.py`: public search and detail with guest privacy rules; amenities filter.
- `app/schemas.py`: `RoommateCriteria`, `RoommatePreviewParams`, `RoommatePreview`, `amenities`.
- `app/matching.py`: per-search criteria (`Wanted`), doubled weights, dealbreakers.
- `app/routers/roommates.py`: criteria on search and detail; public preview counts.
- `tests/test_guest_access.py` (new), `tests/test_roommates.py`, `tests/test_matching.py`, `tests/test_contract.py`, `tests/test_listings.py`.

**Contract** (`lib`)
- `api-spec/openapi.yaml`, plus the regenerated `api-client-react/src/generated/*` and `api-zod/src/generated/*`.

**App: new files** (`artifacts/sakan`)
- `app/welcome.tsx`: first-visit introduction.
- `app/(main)/find/home.tsx`, `app/(main)/find/roommate.tsx`: the guided searches.
- `contexts/SearchContext.tsx`, `utils/search.ts`: search criteria kept apart from the profile; conversion to API parameters and chips.
- `components/Wizard.tsx`: step layout (progress, back, skip, one primary action) and option cards.
- `components/AuthGate.tsx`, `components/AuthReturn.tsx`: progressive registration (reasons, sheet, return to where you were).
- `components/PhoneFrame.web.tsx`, `components/PhoneFrame.tsx`: phone frame on desktop browsers.
- `hooks/usePlaceNames.ts`, `utils/onboarding.ts`.

**App: changed files**
- `app/index.tsx`: welcome once, then Home; no login wall.
- `app/_layout.tsx`: `SearchProvider`, welcome route, phone frame.
- `app/(tabs)/_layout.tsx`: public tabs; Home · Homes · Roommates · Chats · Profile.
- `app/(tabs)/index.tsx`: "What are you looking for?" Home.
- `app/(tabs)/listings.tsx`: guided start, criteria chips, editable results, helpful empty state.
- `app/(tabs)/roommates.tsx`: guided start, guest counts, the "create profile" step, criteria chips.
- `app/(tabs)/chat.tsx`, `app/(tabs)/profile.tsx`, `app/(tabs)/assistant.tsx`: guest versions; sign-out keeps you browsing.
- `app/(auth)/*`: reason banner, "Keep browsing as a guest", return to where you were.
- `app/(main)/_layout.tsx`: no blanket redirect. Protected screens use `<RequireAuth>`: `listings/new`, `listings/[id]/edit`, `my-listings`, `roommates/profile`, `roommates/[userId]`, `chat/[conversationId]`, `blocked`, `feedback`, `admin`.
- `app/(main)/listings/[id]/index.tsx`: guest prompts for Message and Report.
- `app/(main)/roommates/[userId].tsx`: uses the current search's criteria, so its score matches the card.
- `app/(main)/roommates/profile.tsx`: explains that it is "how others see you"; grouped into Your plans / Your habits / About you.
- `components/ListingFiltersSheet.tsx`: edits the same search criteria; adds keyword, location, people and amenities.
- `components/ChipSelect.tsx`: `aria-checked` so selected chips are announced on the web.
- `contexts/AuthContext.tsx`: refreshes data fetched as a guest after signing in.
- `i18n.ts`: all new text.

## 6. Tests and results

- **API (pytest):** all tests pass (116 at the time of writing). New tests cover guest browsing and filtering, guest privacy (no phone, first name only, approximate pins, hidden or removed listings), uncounted guest views, banned members, every protected action still returning 401 without a token, criteria changing the ranking without touching the profile, dealbreakers, same-university filtering, invalid criteria, public counts, and preview counts equal to real results.
- **Contract test:** the guest listing response, the amenities search, criteria searches and `RoommatePreview` validate against `openapi.yaml`.
- **Typecheck:** `pnpm run typecheck` passes.
- **Browser journeys:** 22 of 22 steps pass in Microsoft Edge at phone size (390 × 844):
  - Welcome without a login wall; guest Home.
  - Housing guided search: Back keeps answers, Skip, chips, chip removal, single-step editing.
  - Guest listing page with no phone; friendly prompt on Message; criteria kept after going back.
  - Guest roommate counts; guest Chats and assistant.
  - Sign up from a listing and return to it; Message then opens the chat.
  - Roommate profile creation, then matches with the search kept; a new roommate budget leaves the saved profile unchanged.
  - Detail score equal to the card score; "continue your last search"; sign-out to guest.
  - Phone frame on a 1440 × 900 desktop window.

## 7. Remaining limitations

- **The AI assistant needs an account to send questions.** Guests can see the assistant, but sending a question asks them to sign up, because each question can call the paid OpenAI API and could be abused anonymously.
- **Roommate results need your own roommate profile.** Compatibility compares your habits with others', and the profile is how others find you. Guests and students without a profile see counts only, never people.
- **Guest roommate counts aren't filtered by gender.** Guests haven't told us their gender, so their counts include all students. After sign-up, matches are same-gender only; the guest screen says so.
- **"Anywhere" in the roommate search keeps the area factor.** Choosing "Anywhere" doesn't filter anyone out, but the profile's preferred areas still count for 10 of the 100 points in the ranking.
- **Budget and area are ranking signals in the roommate search, not filters.** This avoids empty results with few students. The preview counts budget overlap, so it can be slightly lower than the number of results, never higher.
- **Public endpoints have no rate limiting** beyond the existing login limiter. Listings are public by design, but a real deployment should add rate limits on `/listings` and `/roommates/preview`.
- **The Leaflet map** logs a harmless console error (`layerPointToLatLng`) when a map is unmounted during its animation. It comes from the unchanged map component.
- **Typed routes:** after adding screens, start Expo once so `.expo/types/router.d.ts` is regenerated before running the typecheck. This is the existing project gotcha.

## 8. Running and testing

```bash
# 1. Database (any Postgres) + API
export DATABASE_URL=postgresql://sakan:sakan@localhost:5432/sakan_dev
export JWT_SECRET=$(openssl rand -hex 32)
pnpm --filter @workspace/api-server run setup
pnpm --filter @workspace/api-server run migrate
SEED_ADMIN_PASSWORD=change-me pnpm --filter @workspace/api-server run seed
pnpm --filter @workspace/api-server run dev           # http://localhost:8080

# 2. App (second terminal, Node 20+)
pnpm install
cd artifacts/sakan
EXPO_PUBLIC_API_URL=http://localhost:8080 pnpm exec expo start --web   # opens in a phone frame on a laptop
EXPO_PUBLIC_API_URL=http://<laptop-ip>:8080 pnpm exec expo start       # Expo Go on a phone

# 3. Checks
TEST_DATABASE_URL=postgresql://sakan:sakan@localhost:5432/sakan_test pnpm --filter @workspace/api-server run test
pnpm run typecheck
```

**Trying the journeys by hand.** Open the app in a private window to see the first-visit welcome screen.
1. Explore as a guest, then **Find a place to live** and answer the four questions.
2. Tap a chip to change one answer. Open a listing and tap **Message**: you are asked to create an account and brought back afterwards.
3. Go to **Roommates** and answer the four questions to see the counts.
4. Sign up, create your roommate profile, then change the roommate budget from its chip. **Profile → Roommate profile** is unchanged.
