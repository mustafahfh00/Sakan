# Sakan: UX redesign after the professor's feedback

The professor's feedback was that Sakan felt confusing and overwhelming. It showed a long list before knowing what the student wanted. Search preferences were tied to the profile. Visitors had to register before they could look around. This document records what was wrong in the code, how the journeys work now, what changed, and how it was tested.

The core idea: Sakan should feel like a guided service, not a database to figure out. A student opens the app, understands what it offers, answers a few questions and gets relevant results. They can search differently tomorrow without touching their profile, and explore before being asked to register.

There were three rounds of feedback. **Round 3** (directly below) brought recommendations back to the top of Home and fixed the maps. **Round 2** reorganised the navigation: a Home feed, three tabs, a header with a Messages shortcut, and a hamburger menu. It replaces the navigation, Home screen and welcome screen described in **Round 1**. Everything else from Round 1 still applies: guided searches, guest browsing, progressive registration, search criteria kept separate from the profile, and the backend changes.

---

# Round 3: "Homes picked for you" on Home, and working maps

## R3.1 Recommendations: questions first, then the picks

**What was wrong.** "Recommended for you" still existed, but almost nobody could see it. It appeared only for signed-in students who had already filled in a roommate profile, and it could only use that profile's budget and areas.

**What it is now.** An obvious, tappable card at the very top of Home, above the search box. It is also in the ☰ menu under Services.

1. **Card: "Homes picked for you".** "Answer 4 quick questions… and we'll recommend the homes that suit you best, with the reasons why." The button is **Get my recommendations**. Guests are asked to create a free account, then go straight on to the questions.
2. **Four questions** (`components/RecommendWizard.tsx`), with the same step layout as the other searches (Step X of 4, Back, Skip, Continue):

   | Step | Question | Options |
   |---|---|---|
   | 1 | What's your monthly budget? (your share) | Ranges · "My usual budget" *(from your profile)* · Custom · No limit |
   | 2 | Where would you like to live? | Anywhere · "My usual areas" *(from your profile)* · Pick neighborhoods |
   | 3 | Which university should it be close to? | Every university, with **yours pre-selected** · Distance doesn't matter |
   | 4 | Who's moving in, and what kind of place? | Just me / 2 / 3 / 4+ · Any / Apartment / Private room / Shared room |

3. **Results** (`app/(main)/recommend.tsx`):
   - Ranked "Pick #1, #2…", each with the reasons it was picked: *In your budget · Your area · Near your university · Recently confirmed · Fits your group*.
   - Your answers appear as chips. Tap one to change only that answer, or tap **Change answers** to go through them again.
4. **Back on Home,** the card turns into **Recommended for you**. It shows a summary of your answers, your top picks in a row, **See all picks** and **Change answers**.

**How the ranking works.** This is the existing server algorithm, now fed by the answers:
- Budget fit gives +40. For a whole apartment, the rent is split across the group.
- Being in a chosen area gives +25.
- Within 2 km of the university gives +20, or +10 within 5 km.
- Being confirmed in the last 14 days gives +10.
- Room for the whole group gives +5.

Your answers are kept on this device only (`SearchContext`) and are **never saved to your profile**. Recommendations never filter the Home feed.

**Backend.** `GET /api/listings/recommended` takes new optional parameters:
- `basedOn=answers` means "use only these answers".
- `budgetMin`, `budgetMax`, `areaIds[]`, `universityId`, `groupSize`, `type` and `limit`.

Without `basedOn=answers`, it works exactly as before, from the profile. The endpoint still requires an account. It is covered by the new `tests/test_recommendations.py`:
- Answers drive the ranking, even without a roommate profile.
- Answers never change the profile.
- The type and group-size options work.
- Invalid answers are rejected.
- Signing in is still required.

## R3.2 Maps

**The bug.** The Find Apartment map (List → Map) stayed grey with no streets, and the page logged `layerPointToLatLng`. The map page calculated the area to show from the shaded circles before the map had a starting position. Leaflet can't measure a circle at that point, so it crashed before loading any tiles. The listing page's map usually worked only because it often has a single pin. The same page runs inside the phone app's WebView, so phones were affected too.

**The fix** (`components/leafletHtml.ts`):
- The map gets a starting view (Sulaimani) before anything is added.
- The area to show is worked out from the plain coordinates.
- A `ResizeObserver` redraws and re-fits the map whenever its box changes size, so it never stays grey.

**Tested in the browser:**
- The Find Apartment map loads tiles and draws every home.
- Tapping a home on the map opens that listing.
- The listing-page map loads tiles.
- No page errors.

## R3.3 Tests (round 3)

- **API:** all 120 tests pass.
- **Typecheck:** passes.
- **Browser test:** 29 of 29 steps pass in Edge at phone size. Everything from round 2, plus:
  - The recommendation card sits above the feed, and a guest is asked to sign up.
  - A signed-in user answers the 4 questions, gets ranked picks with reasons, and a chip edits one answer.
  - Home then shows the picks.
  - The three map checks above.

The map fix only touches the shared map page, but it was **not tested on a physical phone** here.

---

# Round 2: Home feed, bottom navigation, hamburger menu, Messages shortcut

The professor approved the guided searches but asked for a different navigation hierarchy:
- Home should be a feed of listings to browse.
- The guided searches should move to the bottom bar.
- Secondary pages should move into a hamburger menu.
- Messages should get a quick shortcut in the header.

## R2.1 Navigation summary

```
Header (same on the three tabs):  [logo] sakan / screen title            [💬 unread]  [☰]
Bottom tabs:                      Home  ·  Find Apartment  ·  Find Roommate
☰ menu:                           Account · Services · Support · Administration · Sign out
```

- **Bottom bar.** Exactly three tabs with icons and labels. The selected tab is shown in the primary colour, with a tinted pill behind its icon.
- **Header.** Shows the Sakan logo with "sakan" on Home, or the tab name on the other two tabs. On the right are the **Messages** icon and the **☰** menu. Nothing else, to keep it uncluttered.
- **Secondary pages.** These open from the menu or header *on top of* the tabs, each with a Back arrow: My profile, My roommate profile, My listings, Post a listing, Messages, the AI assistant, Feedback, Blocked people and Admin. Android's hardware Back and the browser's Back button return to the tab you came from.
- **Search state.** Opening the menu, Messages or a listing never resets a search. The tabs stay mounted, and searches live in `SearchContext`.

## R2.2 The Home feed

- **Opens straight away for everyone.** The app opens on a scrollable feed of every active listing from `GET /api/listings`. There is no questionnaire, no sign-in and no welcome screen first.
- **Not narrowed by the profile.** The only profile value used is the student's university, and only to show "x km from your university" on each card.
- **Clear cards.** Each card shows a photo, type, monthly rent, title, neighborhood, bedrooms, capacity, distance and freshness. Tapping a card opens the listing.
- **Incremental loading.** Listings load 20 at a time as you scroll, with "You've seen every available home" at the end. Pull down to refresh.
- **Every state is handled.** There are loading, empty, no-match (with "Clear search") and error (with "Try again") states.
- **Light controls only.** A search box and four sort options: Newest, Lowest price, Nearest to my university (students) and Recently confirmed. Advanced filtering stays in Find Apartment.
- **Recommendations stay optional.** "Recommended for you" is kept as a clearly labelled horizontal row ("Based on your roommate profile…") for signed-in students. It is hidden while searching and never filters the feed.
- **A small intro for guests.** Guests see a dismissible introduction at the top ("Find your next home or roommate in Sulaimani.") with Create account and Log in. It replaces the old full-screen welcome page.

## R2.3 The guided searches (both still work)

Both questionnaires now run **inside their tabs**, so the header and tab bar stay visible. Each now has **5 steps**, matching the professor's list:

| | Find Apartment | Find Roommate |
|---|---|---|
| 1 | What kind of place? (plus "Prefer to describe it? Ask the AI assistant") | Your housing situation |
| 2 | Where? (anywhere, near a university plus distance, or a neighborhood) | Budget per month |
| 3 | Budget (ranges, "My usual budget" *from your profile*, custom, or no limit) | Area or university |
| 4 | **How much space?** Bedrooms and number of people | **Lifestyle:** smoking, sleep, tidiness |
| 5 | **Any other requirements?** Furnishing, move-in time, amenities, open to me | **Anything else:** guests, quiet study, pets |

All the earlier behaviour is kept:
- "Step X of 5" with a progress bar, Back, Skip, Continue, and the final "Show homes" / "See matches".
- Back keeps your answers.
- On the results, tap a chip to change just that answer ("Update results"), ✕ removes it, and **New search** restarts. ✕ in the questions returns to the unchanged results.
- The Filters sheet and map are still there.
- Criteria never touch the profile.
- The same compatibility algorithm, scores, highlights, conflicts, guest counts-only view and privacy rules.

The guided searches are independent of the Home feed.

## R2.4 The hamburger menu

| Group | Signed-in items | Notes |
|---|---|---|
| (top) | Your name, role and email | Guests see "You're browsing as a guest" with **Create account** / **Log in** |
| Account | My profile · My roommate profile *(students)* · My listings · Post a listing | |
| Services | Messages *(with unread count)* · AI housing assistant | Guests: AI housing assistant, plus Post a listing (asks them to sign up first) |
| Support | Send feedback · Blocked people | |
| Administration | Admin dashboard | **Admins only** |
| (bottom) | Sign out | Asks for confirmation; you stay in the app as a guest |

- **No Settings item.** The app has no settings screen (language is only shown on My profile), so per the brief no placeholder was added.
- **Open and close.** The menu slides in over the current screen. It closes with ✕, by tapping outside it, with Android Back, or by choosing an item.
- **Signing in from the menu** returns you to the screen you were on.

## R2.5 The Messages shortcut

- A chat icon in the header of all three tabs opens the existing conversations screen (`/messages`).
- **Unread badge.** It shows the real unread count from the existing `GET /api/me/unread-count`, refreshed every 30 seconds, as "99+" above 99. The badge only appears when the count is above zero. Guests make no request.
- **Guests** get the friendly sheet "Create an account to message owners and possible roommates…", with Create account / Log in / Not now.
- Conversations, chats, blocking and reporting are unchanged.

## R2.6 Files changed (round 2)

**New files**
- `components/AppHeader.tsx`: the shared header (title, Messages + badge, ☰).
- `components/AppMenu.tsx`: the grouped navigation drawer.
- `hooks/useUnreadCount.ts`: the unread count, shared by the header and the menu.

**Moved (history kept with `git mv`)**
- `app/(tabs)/listings.tsx` → `app/(tabs)/find-apartment.tsx`: the questions now appear inside the tab.
- `app/(tabs)/roommates.tsx` → `app/(tabs)/find-roommate.tsx`: same.
- `app/(main)/find/home.tsx` → `components/HousingWizard.tsx`: now a reusable component with 5 steps.
- `app/(main)/find/roommate.tsx` → `components/RoommateWizard.tsx`: same.
- `app/(tabs)/chat.tsx` → `app/(main)/messages.tsx`: a screen with a Back arrow, requires an account.
- `app/(tabs)/profile.tsx` → `app/(main)/profile.tsx`: details, roommate profile, Sign out.
- `app/(tabs)/assistant.tsx` → `app/(main)/assistant.tsx`: a screen with a Back arrow.

**Removed**
- `app/welcome.tsx`: replaced by the dismissible intro on Home.

**Changed**
- `app/(tabs)/_layout.tsx`: three tabs and the selected-tab pill.
- `app/(tabs)/index.tsx`: the Home feed.
- `app/index.tsx`: always opens Home.
- `app/_layout.tsx`: welcome route removed.
- `components/Wizard.tsx`: an "embedded" (in-tab) mode; ← and ✕ only appear when there is somewhere to go; Android hardware Back goes to the previous question.
- `utils/search.ts`: chips open the right one of the 5 steps.
- `utils/onboarding.ts`: remembers the dismissed intro.
- `app/(main)/admin.tsx`: its non-admin redirect now points at the new profile route.
- `i18n.ts`: new text for the tabs, header, menu, feed and new steps; unused text removed.

## R2.7 Backend and API changes

None. The Home feed uses the public `GET /api/listings` (already paginated), and the badge uses the existing `GET /api/me/unread-count`. No authorization was changed.

## R2.8 Tests (round 2)

- **API (pytest):** all 116 tests pass.
- **Typecheck:** `pnpm run typecheck` passes.
- **Text keys:** every text key used in the app exists in `i18n.ts`, checked with a script.
- **Browser test:** 23 of 23 steps pass in Microsoft Edge at phone size (390 × 844):
  - The feed appears immediately for a guest.
  - Exactly three tabs.
  - The header has Messages and ☰.
  - Pagination reaches the end of the feed.
  - Search and sort work, and clearing returns the full feed.
  - A card opens its listing, and Back returns to the feed.
  - A guest tapping Messages gets the sign-up prompt.
  - The guest menu shows no private items.
  - Menu → AI assistant → Back.
  - Find Apartment shows 5 steps inside the tab, with no ← on step 1 and the tab bar visible.
  - Back keeps answers; Continue and Skip work; results show chips.
  - A chip edits a single step.
  - New search → ✕ returns to the same results.
  - Switching tabs keeps the search, and the Home feed stays unfiltered.
  - Find Roommate shows 5 steps, then counts only for a guest.
  - Signing up from Find Roommate returns there with the search kept.
  - The student menu has every item and no Admin.
  - My profile, My listings, Feedback and Blocked people open and come back.
  - The unread badge equals the server's count after another user sends a message, and Messages opens that conversation.
  - Signing out from the menu leaves you browsing as a guest.
  - An admin sees Administration and can open the dashboard.
  - Browser Back from a listing returns to the feed.
  - Desktop shows the phone frame.
- **Bug found and fixed by testing:** React Native Web doesn't support `BackHandler`. The Android-only Back handling now runs only on Android, so web no longer shows a developer error banner.

## R2.9 Remaining limitations (round 2)

- **The Android hardware Back button** was not tested on a real device; only the web build was run here. The handling is implemented with `BackHandler` inside the wizard: ← goes to the previous question, and otherwise the default tab and stack behaviour applies.
- **No Settings screen**, so there is no Settings item in the menu.
- **The unread badge** refreshes every 30 seconds, not instantly.

## R2.10 Trying it by hand

1. Open http://localhost:8081 in a private window. The housing feed appears at once, with the guest intro on top. Scroll to the end, search "Goizha" and change the sort.
2. Tap **💬**: you are asked to create an account. Tap **☰**: guest options only.
3. Open **Find Apartment** and answer the five questions. On the results, tap a chip to change one answer, then try **New search** and ✕.
4. Switch to **Home** and back: the feed is unfiltered and the search is still there.
5. Open **Find Roommate**, answer the questions, then **Create a free account**. You return to Find Roommate with your answers kept.
6. Open **☰** and visit each item. Have someone message you, and the **💬** badge shows the count.
7. Log in as `admin@sakan.app` (`admin-pass-123` on the local demo database): the menu shows **Administration**.

---

# Round 1: guided searches, separate search criteria, guest browsing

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
