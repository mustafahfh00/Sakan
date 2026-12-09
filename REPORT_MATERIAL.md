# Sakan: Capstone 2 Report Material

> **How to use this file.** Everything below was extracted from the repository (code, docs, git history) or from a test run made on 2026-12-06. Items that cannot be known from the repo are marked `[NEEDS INPUT: ...]`. Every external source is marked `[VERIFY]` and must be checked before citing.
>
> **Important correction to the brief.** The prompt assumed an Android/Kotlin/Firebase project. The repository is actually a **cross-platform React Native (Expo) mobile app with a Python FastAPI backend and a PostgreSQL database**. All technology statements below follow the code, not the brief.

## Facts used throughout (verified from the repo)

| Fact | Value | Source |
|---|---|---|
| App name / domain | Sakan, student housing and roommate finder, Sulaimani, Kurdistan Region of Iraq | `README.md` |
| Course context | SE 491 capstone, American University of Iraq, Sulaimani | `README.md` |
| Mobile app | Expo SDK ~57, React Native 0.86.3, React 19.2.3, Expo Router ~57, NativeWind 4, TanStack Query 5, react-hook-form, i18next | `artifacts/sakan/package.json` |
| Backend | Python 3.12, FastAPI 0.143, Uvicorn 0.54, SQLAlchemy 2.0.54 (async), Alembic 1.20, Pydantic 2.14, bcrypt 5.0, PyJWT 2.15, psycopg 3.3 | `artifacts/api-server/requirements*.txt`, installed versions |
| Database | PostgreSQL (16 used in README and tests), 24 tables | `app/models.py` |
| API | 71 REST operations, described in one OpenAPI 3.1 file; client hooks and Zod schemas generated with Orval | `lib/api-spec/openapi.yaml` |
| Size | about 6,300 lines of backend Python (`app/`), about 10,500 lines of mobile TypeScript | line counts |
| Tests | 134 automated backend tests in 13 files; **134 passed in 62.70 s** on 2026-12-06 | pytest run |
| Frontend tests | None found in the repo | `find` |
| Deployment | Docker image for the API, `render.yaml` blueprint (Render), Cloud Run instructions, EAS config for an Android build | `render.yaml`, `docs/DEPLOYMENT.md`, `eas.json` |
| Languages in UI | English only; Kurdish (ckb) and Arabic (ar) are stored for user preference and place names, but UI strings exist only in `en` | `i18n.ts` |
| Git history | 15 commits, 2026-09-11 to 2026-12-06; 12 by `mustafahfh00`, 3 by "Replit Agent" (initial scaffold) | `git log` |
| Team members | `[NEEDS INPUT: names, student IDs, roles of every group member. Git shows one author account only.]` | |

---

# Preliminary pages

## Suggested project titles
1. **Sakan: A Mobile Platform for Student Housing and Roommate Matching in Sulaimani**
2. **Sakan: An End-to-End Rental Workflow, from Search to Signed Contract, for University Students in the Kurdistan Region of Iraq**
3. **Designing and Implementing a Guided, Trust-Oriented Housing and Roommate Application for Students**

## Abstract (draft, about 190 words)
University students in Sulaimani commonly find housing through informal channels such as social-media posts and personal contacts, which offer little structure, no way to verify listings, and no support after the first message. This project presents Sakan, a cross-platform mobile application that supports the whole rental journey for students and property owners. Following an iterative, feedback-driven process, we built a React Native (Expo) client and a FastAPI/PostgreSQL backend described by a single OpenAPI contract. The system provides guided apartment and roommate search, a transparent 0-100 roommate compatibility score, ranked recommendations with explanations, an AI housing assistant, in-app messaging, and moderation tools. A second phase added the transaction workflow: viewing requests, rental applications, digital contracts with in-app signatures, deposit and rent tracking with receipts, two-way reviews, document-based verification badges, a duplicate-photo guard, and maintenance requests. The backend is covered by 134 automated tests, all of which pass. Results show that the main workflows operate end to end through the API; user-level evaluation on real devices and with real users remains `[NEEDS INPUT: UAT results]`. Sakan demonstrates that a student-focused platform can move beyond listing browsing to support agreement, payment tracking and trust.

## Acknowledgements (template)
We would like to express our sincere gratitude to our supervisor, **Dr. Hoger Mahmud**, for his guidance, feedback and encouragement throughout this project. We also thank the Faculty of `[NEEDS INPUT: faculty/department name]` at the American University of Iraq, Sulaimani, our instructors, the students and property owners who gave us feedback `[NEEDS INPUT: confirm or remove]`, and our families and friends for their support.

## List of Figures (proposed)
| No. | Title | Where to get it |
|---|---|---|
| Fig. 3.1 | Use case diagram | Section 3.1 (PlantUML) |
| Fig. 3.2 | System architecture (client-server, layered) | Section 3.2 (Mermaid) |
| Fig. 3.3 | Class diagram of the backend domain | Section 3.2 (Mermaid) |
| Fig. 3.4 | Data flow diagram, level 1 | Section 3.2 (Mermaid) |
| Fig. 3.5 | Entity-relationship diagram | Section 3.2 (Mermaid) |
| Fig. 3.6 | Sequence diagram of the rental journey | Section 3.3 (Mermaid) |
| Fig. 3.7 | Roommate compatibility factor weights | Section 3.3 (chart from the weights) |
| Fig. 4.1 to 4.x | App screenshots (see the checklist in 4.2) | Screenshots |
| Fig. 4.y | Terminal output of the passing test suite | Screenshot of `pytest` run |

## List of Tables (proposed)
| No. | Title |
|---|---|
| Table 2.1 | Comparison of existing solutions |
| Table 2.2 | Technology stack and justification |
| Table 3.1 | Functional requirements |
| Table 3.2 | Non-functional requirements |
| Table 3.3 | Database tables summary |
| Table 3.4 | Compatibility score weights |
| Table 4.1 | Automated test summary (per file) |
| Table 4.2 | Test case table |
| Table 5.1 | Objectives vs. outcomes |

---

# Chapter 1: Introduction

*This chapter introduces the housing problem faced by university students in Sulaimani, states the aim and measurable objectives of Sakan, and defines what the project does and does not cover.*

## 1.1 Project background and context
> Assumptions inferred from the code and README are flagged. `[NEEDS INPUT: real statistics, survey data or interviews about student housing in Sulaimani]`.

Students at the universities of Sulaimani (the code seeds the American University of Iraq, Sulaimani, and the University of Sulaimani, with coordinates for each) often have to find accommodation away from their families. Housing information is typically spread across social-media posts, word of mouth and broker contacts `[NEEDS INPUT: confirm with your own research]`. This has three consequences that the design of Sakan responds to:

1. **Discovery is unstructured.** Students must scroll long lists before they can say what they want. The repository's own UX document records that the first version "felt confusing and overwhelming" after the supervisor's feedback, which led to guided searches and guest browsing (`docs/UX-REDESIGN.md`).
2. **Finding a compatible roommate is left to chance.** Sakan therefore stores a lifestyle profile and computes an explainable compatibility score.
3. **Trust and follow-through are missing.** Informal channels offer no verification, no record of agreements and no tracking of payments. Sakan's second phase adds verification badges, contracts, payment receipts and reviews.

**Contribution.** Sakan is a complete, deployable system: a mobile client, a documented REST API with a machine-readable contract, a relational database with migrations, and an automated test suite. It supports students (search, roommates, rental journey) and owners (listings, applications, contracts, payments, maintenance) and provides administrators with moderation and verification tools.

## 1.2 Aims and objectives
**Aim.** To design, implement and evaluate a mobile application that helps university students in Sulaimani find housing and roommates and complete the rental process with greater structure and trust.

| ID | Objective (measurable) | Realised by (evidence in the repo) |
|---|---|---|
| O1 | Provide secure registration and login for students, owners and admins, with profiles and a guest browsing mode. | `routers/auth.py`, `security.py` (bcrypt, JWT 7-day tokens, login limiter 5 attempts / 15 min), `tests/test_auth.py` (21), `tests/test_guest_access.py` |
| O2 | Let owners publish, edit, hide, confirm and mark listings as rented, with photos and a map position. | `routers/listings.py`, `routers/photos.py`, `ListingForm.tsx`, `tests/test_listings.py` (25) |
| O3 | Provide guided search and filtering by price, type, rooms, furnishing, amenities, gender, area and distance to a university, in list and map view. | `listings.py` `search()`, `HousingWizard.tsx`, `LeafletMap` components |
| O4 | Match students as roommates with a transparent 0-100 score that explains the reasons. | `matching.py`, `routers/roommates.py`, `tests/test_matching.py` (9), `tests/test_roommates.py` (15) |
| O5 | Offer one-to-one messaging with unread counts, shared listing cards and blocking. | `routers/messaging.py`, `tests/test_messaging.py` (7) |
| O6 | Offer an AI assistant that turns a free-text request into search filters, working with or without an OpenAI key. | `assistant.py`, `tests/test_assistant.py` (8) |
| O7 | Recommend homes with ranked reasons. | `listings.py` `recommended()`, `RecommendWizard.tsx`, `tests/test_recommendations.py` (4) |
| O8 | Support safety and moderation: reports, blocking, admin review, bans, feedback. | `routers/moderation.py`, `admin.tsx`, `tests/test_moderation.py` (7) |
| O9 | Support the rental transaction: viewing requests, applications, digital contracts with signatures, deposit/rent schedule with receipts, and reviews. | `routers/rental.py`, `rentals.tsx`, `contracts/[id].tsx`, `tests/test_rental.py` (9) |
| O10 | Increase trust: document-based verification badges, duplicate-photo detection, public trust profile, and maintenance requests after move-in. | `routers/trust.py`, `routers/maintenance.py`, `tests/test_trust.py` (5) |
| O11 | Keep the client and server consistent through one OpenAPI contract, with automated checks. | `lib/api-spec/openapi.yaml`, Orval codegen, `tests/test_contract.py` (7) |
| O12 | Make the system deployable. | `Dockerfile`, `render.yaml`, `docs/DEPLOYMENT.md`, `eas.json` |

## 1.3 Scope and limitations
**Included (from the code).** Accounts for student, owner and admin; guest browsing; listings with up to several photos stored in PostgreSQL; guided search; roommate profiles and matching; recommendations; AI assistant (OpenAI or built-in rule parser); chat; reports and blocking; admin dashboard; viewings; applications; contracts; payment tracking; reviews; verification; duplicate-photo guard; maintenance requests.

**Excluded or incomplete.**
- **No real payment processing.** Payments are recorded and confirmed by the owner; no FIB, ZainCash or card gateway is integrated.
- **Contracts are in-app records, not legally verified documents.** Signing is a typed name with a timestamp. No PDF export yet. `[NEEDS INPUT: whether the supervisor or a legal advisor reviewed the contract template]`.
- **No SMS or email delivery.** Notifications are chat messages; the push-token column exists but no push service is wired.
- **English UI only**, although the data model and place names already hold Kurdish and Arabic.
- **No frontend automated tests**; only the backend has a test suite. The Android hardware back button and real devices were not tested (`docs/UX-REDESIGN.md`); only the web build was run.
- **Favorites table exists but no screen uses it** (`models.py` comment).
- **Duplicate-photo detection is exact-match (SHA-256)**; resized or cropped copies pass.
- **Rate limiting only on login**; the limiter is in-memory and resets on restart.
- **Identity documents are stored in the main database**; no encryption at rest or retention policy.

**Constraints.** `[NEEDS INPUT: time, team size, hardware, budget, API limits such as the OpenAI key being optional]`.

---

# Chapter 2: Literature review and methodology

*This chapter reviews existing housing and roommate platforms, identifies the gaps Sakan addresses, and describes the development methodology and technology stack.*

## 2.1 Literature review

> **Every entry below is a suggestion from general knowledge, not from the repo.** The feature claims in the comparison table are drafts. Open each site or app, confirm what it does today, and fix the table before submission. `[VERIFY]` marks every item.

### 2.1.1 Existing solutions
| # | Solution | What it does | Weaknesses / gaps for our context | How Sakan responds |
|---|---|---|---|---|
| 1 | **SpareRoom** (UK roommate and room marketplace) `[VERIFY]` | Listings of rooms and flatmate adverts with search and messaging. | Aimed at the UK market; not tailored to students in Iraq or to local universities and neighborhoods. | Local universities and neighborhoods, distance to your university, local phone format. |
| 2 | **Roomster / Roomi** (roommate apps) `[VERIFY]` | Roommate search and matching profiles. | Not localized; limited post-match support; coverage in Iraq unlikely `[VERIFY]`. | Explainable compatibility score and a rental workflow after the match. |
| 3 | **Uniplaces / Student.com** (international student housing) `[VERIFY]` | Book student accommodation online with contracts and payments. | Focus on international markets and large providers; not on small local owners. | Owner-centric workflow suitable for individual landlords. |
| 4 | **Property portals in the region (for example Bayut, Property Finder, OLX)** `[VERIFY: which are active in Iraq]` | Property listings with search. | General property market rather than student needs; limited roommate features; contract and payment follow-up is outside the app. | Student-specific filters, roommate finder and in-app agreement. |
| 5 | **Facebook groups / Marketplace and Telegram groups** (informal channels) `[VERIFY and add evidence from your own survey]` | Free posting and chat. | No structure, no verification, duplicates and stale posts, no contract or payment record. | Verified badges, duplicate-photo guard, "still available" confirmation, contracts and receipts. |
| 6 | **Airbnb / Booking.com** (short-stay platforms) `[VERIFY]` | Booking with reviews and payments. | Designed for short stays; not for semester or year-long leases or roommate sharing. | Lease-based contracts, monthly schedule and roommate matching. |
| 7 | **Zillow / Apartments.com** (US rental portals) `[VERIFY]` | Search, saved searches, applications, tours. | Not available or relevant locally; much of the workflow depends on US systems. | Same pattern (tour, apply, lease) adapted to local needs. |
| 8 | **Research areas:** (a) recommender systems and explainable recommendation, (b) trust and reputation systems in online marketplaces, (c) roommate or team-matching algorithms. | Provide the theory for ranked suggestions with reasons, reviews and badges, and weighted compatibility scores. | `[NEEDS INPUT: find 2 to 3 peer-reviewed papers for each area; do not cite until confirmed]` | Rule-based weighted scoring with visible reasons; two-way reviews and verification. |

### 2.1.2 Comparison table (draft: confirm every cell)
| Feature | Sakan | SpareRoom | Roomster | Student.com | Regional portals | Informal groups |
|---|---|---|---|---|---|---|
| Local universities and neighborhoods | Yes | No | No | Partial | Partial | n/a |
| Guest browsing without account | Yes | `[VERIFY]` | `[VERIFY]` | `[VERIFY]` | `[VERIFY]` | Yes |
| Roommate matching with explained score | Yes | Partial `[VERIFY]` | Yes `[VERIFY]` | No `[VERIFY]` | No | No |
| In-app chat | Yes | Yes `[VERIFY]` | Yes `[VERIFY]` | Partial | Varies | Yes |
| AI free-text assistant | Yes | No `[VERIFY]` | No `[VERIFY]` | No `[VERIFY]` | No `[VERIFY]` | No |
| Viewing booking | Yes | `[VERIFY]` | `[VERIFY]` | Partial | `[VERIFY]` | No |
| Digital contract | Yes (record) | No `[VERIFY]` | No `[VERIFY]` | Yes `[VERIFY]` | No `[VERIFY]` | No |
| Payment schedule and receipts | Yes (tracking) | No `[VERIFY]` | No `[VERIFY]` | Yes `[VERIFY]` | No `[VERIFY]` | No |
| Verification badge | Yes | `[VERIFY]` | `[VERIFY]` | `[VERIFY]` | `[VERIFY]` | No |
| Maintenance requests | Yes | No `[VERIFY]` | No `[VERIFY]` | `[VERIFY]` | No | No |

**Gaps identified (draft).** Existing global platforms rarely combine (i) local student context, (ii) roommate matching with explanations, and (iii) a post-match transaction workflow (viewing, application, contract, payments, maintenance) for individual landlords. Informal channels dominate locally `[NEEDS INPUT: evidence]` but provide no structure or trust. Sakan targets exactly this combination.

### 2.1.3 Technical references (real, but verify details)
Official documentation for the frameworks the project uses: Expo, React Native, Expo Router, FastAPI, SQLAlchemy, Alembic, PostgreSQL, TanStack Query, OpenAPI Specification, Leaflet / OpenStreetMap, OpenAI API. Standards and papers: JWT (RFC 7519), the bcrypt paper (Provos and Mazieres, 1999), Fielding's REST dissertation (2000), the Agile Manifesto (2001). Suggested IEEE entries are in the References section.

## 2.2 Development methodology
**Model: iterative and incremental (Agile-style), with supervisor feedback driving each iteration.** The git history shows this pattern:

| Date | Iteration (commit) | Evidence |
|---|---|---|
| 2026-09-11 | Initial scaffold (Replit Agent) | `0c05d76` |
| 2026-10-10 | Replace Express API with FastAPI; listings and photos; roommates, messaging, moderation, AI assistant, maps, recommendations; deployment | `63a883e`, `3501649`, `4be76a2`, `4b4035c` |
| 2026-10-11 | Clean-up, explanatory comments, software design document (CRC cards, UML, sequence diagrams) | `5eeca16`, `7a173ec`, `87b5704` |
| 2026-11-07 | UX redesign after supervisor feedback: guided search, guest browsing, separate search criteria | `4f86ea2`, `docs/UX-REDESIGN.md` (three feedback rounds) |
| 2026-11-18 | Navigation redesign; "Homes picked for you"; map fix | `836b4c6`, `30b7fc2` |
| 2026-12-06 | Rental journey (Tier 1) and trust/maintenance (Tier 2) after instructor feedback that the app was too basic for real users | `3afb0cb` |

**Justification.** Requirements changed after feedback in three rounds (UX document) and again at the end of the project; an iterative model with short feedback loops handled this better than a plan-driven waterfall. Branches per feature (`feature/fastapi-backend`, `feature/listings`, `feature/roommates-messaging-ai`, `feature/ux-redesign`) show incremental delivery. `[NEEDS INPUT: team practices such as stand-ups, sprint length, task board]`.

### Technology stack
| Layer | Choice | Why chosen over alternatives (draft rationale; edit to match your real reasons) |
|---|---|---|
| Mobile client | **React Native 0.86 with Expo ~57, Expo Router** | One codebase for Android, iOS and web (`README.md` says Android-first); faster than separate native apps; file-based routing. Alternative: native Kotlin (Android only). |
| Styling | NativeWind 4 (Tailwind for React Native), plus StyleSheet | Fast styling with consistent tokens. |
| State and data fetching | **TanStack Query 5** | Caching, refetching and invalidation, used for polling chats and rental lists. Alternative: Redux. |
| Forms | react-hook-form with Zod resolvers | Shared validation rules between client and server (`lib/api-zod`). |
| Maps | Leaflet in a WebView, OpenStreetMap tiles | No API key or billing, unlike Google Maps. |
| i18n | i18next, react-i18next | All text in one file; ready for Kurdish and Arabic. |
| Backend | **Python 3.12, FastAPI, Uvicorn** | Automatic validation and OpenAPI generation; async I/O. Alternative: the original Express server (replaced in commit `63a883e`). |
| ORM and migrations | **SQLAlchemy 2 (async), Alembic** | Typed models, versioned schema (5 migrations, 0001 to 0005). |
| Database | **PostgreSQL** | Relational integrity, arrays, JSONB, partial unique indexes. Alternative: Firebase/NoSQL, rejected because the data is highly relational. |
| Security | bcrypt (12 rounds), JWT HS256 (7 days), CORS, security headers, login rate limiter | Standard, well documented. |
| API contract | **OpenAPI 3.1, Orval** | Generates React Query hooks and Zod types so client and server cannot drift; checked by `test_contract.py`. |
| AI | OpenAI chat completions (optional) with a rule-based fallback | Works without a key or network; searching is always done on our own database. |
| Tests | pytest, httpx/Starlette TestClient, real PostgreSQL | Tests run against the same database engine as production. |
| Deployment | Docker, Render blueprint, optional Google Cloud Run + Cloud SQL, Expo EAS | `render.yaml`, `docs/DEPLOYMENT.md`, `eas.json`. |
| Tooling | pnpm workspaces, TypeScript ~5.9 (root) / ~6.0 (app), Prettier, Git and GitHub | Monorepo with shared libraries. |
| Design tools | `[NEEDS INPUT: Figma or other tools used]` | |

---

# Chapter 3: System architecture, design and implementation

*This chapter specifies what the system must do, shows its architecture and data model, and explains the most important implementation decisions.*

## 3.1 Requirements analysis

### Functional requirements (Table 3.1; derived from the implemented features)
| ID | Requirement |
|---|---|
| FR1 | The system shall let a user register as a student (with university) or owner, log in, and edit their profile. |
| FR2 | The system shall let guests browse listings and limited roommate previews without an account, and ask them to sign in only when an action needs it. |
| FR3 | The system shall let owners create, edit, hide, confirm as still available, mark as rented, and delete listings with photos and map position. |
| FR4 | The system shall provide guided and filtered search of listings, in list and map view, including distance to a university. |
| FR5 | The system shall let students keep a roommate profile and search roommates with a 0-100 compatibility score and reasons. |
| FR6 | The system shall recommend listings ranked by budget, area, distance, freshness and group size, and show the reasons. |
| FR7 | The system shall convert a free-text request into listing filters (AI assistant). |
| FR8 | The system shall provide one-to-one chat with unread counts, shared listing cards and blocking. |
| FR9 | The system shall let users report listings, people and messages, and let admins resolve reports, ban users and read feedback. |
| FR10 | The system shall let a student request a viewing (in person or video) and let the owner confirm, decline, reschedule or complete it. |
| FR11 | The system shall let a student apply to rent a home and let the owner accept or reject; only one open application per student per listing. |
| FR12 | The system shall let the owner generate a rental contract from an accepted application, and let both parties sign; when both have signed, the lease becomes active, the listing becomes rented and other applicants are rejected. |
| FR13 | The system shall create a deposit and monthly rent schedule, let the tenant report payment and the owner confirm it with a receipt number. |
| FR14 | The system shall let both parties review each other after a signed contract, and show listing and user ratings. |
| FR15 | The system shall let owners and students request verification with a document photo, and let admins approve or reject it; verified users get a badge. |
| FR16 | The system shall refuse a listing photo that is already used by another person's listing. |
| FR17 | The system shall let a tenant with an active lease report maintenance problems and let the owner update their status. |
| FR18 | The system shall notify the other party of each rental step by a chat message and show badge counts for pending actions. |

### Non-functional requirements (Table 3.2)
| Area | Requirement | How the code supports it |
|---|---|---|
| Security | Passwords never stored in plain text; protected endpoints require identity. | bcrypt hashing (`security.py`), JWT bearer tokens, `CurrentUserId` dependency, role checks, ban check in `active_user`. |
| Security | Brute-force protection. | `rate_limit.py`: 5 login attempts per IP per 15 minutes (in-memory). |
| Security | Input validation. | Pydantic strict models with `extra="forbid"`; friendly validation messages (`errors.py`); CHECK constraints in the database. |
| Security | Authorization of records. | Contract, payment, viewing and maintenance endpoints return 404 to non-parties and 403 for the wrong role (tested in `test_rental.py`, `test_trust.py`). |
| Security | Safe file upload. | Magic-number sniffing, 5 MB limit (`routers/photos.py`). |
| Privacy | Exact address only if the owner allows. | `public_location()` in `listings.py`; phone shown only if visible. |
| Usability | Guided flows, guest access, empty states, plain-language errors. | Wizards (`HousingWizard`, `RoommateWizard`, `RecommendWizard`); `docs/UX-REDESIGN.md`. |
| Reliability | Consistent errors; schema versioned. | `{"error": {code, message}}` envelope; Alembic migrations. |
| Maintainability | Single contract; typed code; documented code. | OpenAPI + Orval; TypeScript; explanatory comments in every backend file. |
| Performance | Indexed queries; polling instead of sockets. | Indexes in `models.py`/migrations; chat polls every 4 s, lists 10-30 s. `[NEEDS INPUT: measured response times; none were measured]` |
| Portability | Runs on any Docker host. | `Dockerfile`, `render.yaml`. |
| Scalability | Stateless API, relational DB. | Weakness: login limiter and polling are not horizontally scalable (see 4.3). |

### Use case diagram (Fig. 3.1, PlantUML)
```plantuml
@startuml
left to right direction
actor Guest
actor Student
actor Owner
actor Admin
Student --|> Guest
rectangle Sakan {
  usecase "Browse listings" as UC1
  usecase "Guided apartment search" as UC2
  usecase "Register / Log in" as UC3
  usecase "Message owner or roommate" as UC4
  usecase "Find roommate (compatibility)" as UC5
  usecase "Ask AI assistant" as UC6
  usecase "Request viewing" as UC7
  usecase "Apply to rent" as UC8
  usecase "Sign contract" as UC9
  usecase "Pay deposit / rent (report)" as UC10
  usecase "Review owner / tenant" as UC11
  usecase "Report maintenance problem" as UC12
  usecase "Post and manage listings" as UC13
  usecase "Answer viewings and applications" as UC14
  usecase "Create contract" as UC15
  usecase "Confirm payment, issue receipt" as UC16
  usecase "Update maintenance status" as UC17
  usecase "Request verification" as UC18
  usecase "Resolve reports / ban" as UC19
  usecase "Approve verification" as UC20
}
Guest --> UC1
Guest --> UC2
Guest --> UC3
Student --> UC4
Student --> UC5
Student --> UC6
Student --> UC7
Student --> UC8
Student --> UC9
Student --> UC10
Student --> UC11
Student --> UC12
Student --> UC18
Owner --> UC13
Owner --> UC14
Owner --> UC15
Owner --> UC9
Owner --> UC16
Owner --> UC17
Owner --> UC11
Owner --> UC18
Owner --> UC4
Admin --> UC19
Admin --> UC20
@enduml
```

### Use case specifications
**UC-A. Request a viewing**
- *Actor:* Student. *Preconditions:* signed in as student; listing is active and not the student's own.
- *Main flow:* (1) Student opens a listing and taps "Request a viewing". (2) Chooses day, time, mode and optional note. (3) System checks the time is in the future and that no open request exists for this listing. (4) System saves the request as `pending` and posts a chat message to the owner. (5) Owner confirms. (6) Status becomes `confirmed`; the student is notified.
- *Alternative flows:* 3a past time or duplicate request: error shown (400/409). 5a owner declines or suggests a new time (status `declined` or `confirmed` at the new time). 5b either party cancels.
- *Postconditions:* viewing stored with its status; owner badge count updated.

**UC-B. Apply to rent and accept**
- *Actor:* Student, Owner. *Preconditions:* listing active; student signed in.
- *Main flow:* (1) Student enters move-in date, lease length, number of people, message. (2) System validates (date not past, people not above the listing's maximum, no open application). (3) Owner sees the application in "My rentals" and accepts. (4) Student is notified.
- *Alternative:* 2a validation fails; 3a owner rejects; student may apply again after rejection; student can withdraw.
- *Postcondition:* application `accepted`.

**UC-C. Create and sign a contract**
- *Actor:* Owner, Student. *Preconditions:* application accepted, no contract yet.
- *Main flow:* (1) Owner taps "Create contract". (2) System fills rent, currency and deposit from the listing, dates from the application, and generates the agreement text. (3) Both read the text and type their full name to sign. (4) When both signatures exist, the contract becomes `active`, the listing becomes `rented`, other open applications are rejected and notified, and the payment schedule is created.
- *Alternative:* either party cancels while unsigned (application becomes `withdrawn`); the owner can end an active lease.
- *Postconditions:* signatures stored with timestamps; deposit and monthly rent rows created.

**UC-D. Pay and confirm rent**
- *Actor:* Student, Owner. *Preconditions:* active contract.
- *Main flow:* (1) Tenant opens the payment, chooses cash, bank transfer, mobile wallet or other, and taps "I paid". (2) Status becomes `reported`; the owner is notified. (3) Owner taps "Confirm received". (4) System sets `paid`, stores the time and issues a receipt number (`SKN-YYYYMM-XXXXXX`).
- *Alternative:* the owner can mark a payment as paid without a tenant report (recorded as cash). Overdue is derived when `due` and the due date has passed.

**UC-E. Get verified**
- *Actor:* Owner or Student, Admin.
- *Main flow:* (1) User uploads a document photo and sends it. (2) System checks the photo belongs to the user and that no pending request exists. (3) Admin sees the queue and approves or rejects (with a note). (4) An approved user shows a "Verified" badge and a public trust profile.
- *Alternative:* a rejected user may resubmit.

**UC-F. Report and resolve maintenance**
- *Actor:* Student (tenant), Owner. *Preconditions:* active contract.
- *Main flow:* (1) Tenant files a request (category, title, optional description and photo). (2) Owner is notified. (3) Owner marks it seen, in progress, then fixed; tenant is notified at each change.
- *Alternative:* a fixed request cannot be changed again; owners cannot file requests.

## 3.2 System design and architecture

### Architectural pattern
Sakan follows a **client-server architecture** with a **layered REST backend** and a **contract-first API**. The mobile client uses a component-based structure with hooks and a server-state cache (closest to MVVM: screens = view; React Query hooks and contexts = view-model; the REST API and database = model).

```mermaid
flowchart LR
  subgraph Client["Client (Expo / React Native, also web)"]
    S[Screens: Expo Router] --> H[Generated React Query hooks]
    S --> C[Contexts: Auth, Search]
    H --> F[custom-fetch: JWT bearer]
  end
  F -- "HTTPS JSON /api" --> M
  subgraph Server["Server (FastAPI)"]
    M[Middleware: CORS, security headers, logging] --> R[Routers: auth, listings, roommates, messaging, rental, trust, maintenance, moderation, assistant, photos]
    R --> D[Dependencies: auth, session]
    R --> L[Domain logic: listings.py, matching.py, assistant.py, profiles.py]
    L --> O[SQLAlchemy models]
  end
  O --> P[(PostgreSQL)]
  L -. optional .-> AI[OpenAI API]
  S -. WebView .-> OSM[OpenStreetMap tiles]
  X[OpenAPI spec] -. Orval codegen .-> H
  X -. contract test .-> R
```
**Explanation.** The mobile app never talks to the database. Every action is an HTTPS request to the FastAPI service, which validates input (Pydantic), authenticates the user (JWT), applies business rules in routers and domain modules, and persists data through SQLAlchemy to PostgreSQL. The OpenAPI file is the single source of truth: Orval generates the client hooks and Zod schemas from it, and `test_contract.py` checks that the server implements every operation. Chat uses polling instead of WebSockets (simpler to deploy).

### Class diagram (Fig. 3.3, backend domain)
```mermaid
classDiagram
  class User { id; role; fullName; email; phone; gender; universityId; isBanned }
  class Listing { id; ownerId; type; rentAmount; deposit; status; lastConfirmedAt }
  class RoommateProfile { userId; situation; budget; sleepSchedule; cleanliness; smoking }
  class Conversation { id; listingId }
  class Message { id; senderId; body; sharedListingId }
  class Viewing { id; listingId; studentId; ownerId; scheduledAt; mode; status }
  class Application { id; listingId; studentId; moveInDate; leaseMonths; status }
  class Contract { id; applicationId; rentAmount; depositAmount; startDate; endDate; terms; status; signatures }
  class Payment { id; contractId; kind; amount; dueDate; status; receiptNo }
  class Review { id; contractId; authorId; targetId; rating }
  class Verification { id; userId; kind; documentUrl; status }
  class MaintenanceRequest { id; contractId; category; title; status }
  class Report { id; targetType; reason; status }
  User "1" --> "*" Listing : owns
  User "1" --> "0..1" RoommateProfile
  Listing "1" --> "*" Viewing
  Listing "1" --> "*" Application
  Application "1" --> "0..1" Contract
  Contract "1" --> "*" Payment
  Contract "1" --> "*" Review
  Contract "1" --> "*" MaintenanceRequest
  Conversation "1" --> "*" Message
  User "1" --> "*" Verification
  User "1" --> "*" Report : reports
```
Supporting service modules: `listings.py` (search, detail, recommended, distance), `matching.py` (compatibility), `assistant.py` (OpenAI and rule extractors), `security.py` (hashing, tokens), `rate_limit.py` (login limiter), `errors.py` (error envelope).

### Data flow diagram, level 1 (Fig. 3.4)
```mermaid
flowchart LR
  St[Student] -->|search, apply, sign, pay| A((Sakan API))
  Ow[Owner] -->|listings, answers, contracts, confirmations| A
  Ad[Admin] -->|decisions| A
  A -->|results, notifications| St
  A -->|requests, applications| Ow
  A --> DB[(D1 PostgreSQL)]
  DB --> A
  A -->|filters request| AI[OpenAI optional]
  AI -->|JSON filters| A
```

### Entity-relationship diagram (Fig. 3.5)
```mermaid
erDiagram
  UNIVERSITIES ||--o{ USERS : "studies at"
  NEIGHBORHOODS ||--o{ LISTINGS : "located in"
  USERS ||--o{ LISTINGS : owns
  USERS ||--o| ROOMMATE_PROFILES : has
  LISTINGS ||--o{ LISTING_PHOTOS : has
  USERS ||--o{ UPLOADED_PHOTOS : uploads
  USERS ||--o{ FAVORITES : saves
  LISTINGS ||--o{ FAVORITES : "saved as"
  CONVERSATIONS ||--o{ CONVERSATION_PARTICIPANTS : has
  USERS ||--o{ CONVERSATION_PARTICIPANTS : joins
  CONVERSATIONS ||--o{ MESSAGES : contains
  USERS ||--o{ BLOCKS : blocks
  USERS ||--o{ REPORTS : files
  USERS ||--o{ ADMIN_ACTIONS : performs
  USERS ||--o{ FEEDBACK : sends
  USERS ||--o{ AI_QUERIES : asks
  USERS ||--o{ PASSWORD_RESETS : requests
  LISTINGS ||--o{ VIEWINGS : receives
  LISTINGS ||--o{ APPLICATIONS : receives
  USERS ||--o{ VIEWINGS : "student/owner"
  USERS ||--o{ APPLICATIONS : "student/owner"
  APPLICATIONS ||--o| CONTRACTS : "becomes"
  CONTRACTS ||--o{ PAYMENTS : schedules
  CONTRACTS ||--o{ REVIEWS : "reviewed in"
  CONTRACTS ||--o{ MAINTENANCE_REQUESTS : has
  USERS ||--o{ VERIFICATIONS : submits
  USERS {
    uuid id PK
    enum role
    string email UK
    string phone
    string password_hash
    bool is_banned
  }
  LISTINGS {
    uuid id PK
    uuid owner_id FK
    enum type
    int rent_amount
    int deposit
    enum status
    date available_from
    timestamptz last_confirmed_at
  }
  APPLICATIONS {
    uuid id PK
    uuid listing_id FK
    uuid student_id FK
    date move_in_date
    int lease_months
    string status
  }
  CONTRACTS {
    uuid id PK
    uuid application_id FK_UK
    int rent_amount
    int deposit_amount
    date start_date
    date end_date
    text terms
    string status
    timestamptz owner_signed_at
    timestamptz student_signed_at
  }
  PAYMENTS {
    uuid id PK
    uuid contract_id FK
    string kind
    int amount
    date due_date
    string status
    string receipt_no
  }
  VERIFICATIONS {
    uuid id PK
    uuid user_id FK
    string kind
    string document_url
    string status
  }
```
**Table summary (Table 3.3).** 24 tables: `universities`, `neighborhoods`, `users`, `listings`, `listing_photos`, `uploaded_photos`, `favorites`, `roommate_profiles`, `conversations`, `conversation_participants`, `messages`, `blocks`, `password_resets`, `reports`, `admin_actions`, `feedback`, `ai_queries`, `viewings`, `applications`, `contracts`, `payments`, `reviews`, `verifications`, `maintenance_requests`. Status columns in the rental tables are text with CHECK constraints; `applications` has a partial unique index (one open application per student and listing); `contracts.application_id` is unique; `reviews` has a unique index on (contract, author).

## 3.3 Implementation details

### Key milestones (from git history)
| Date | Milestone | Commit |
|---|---|---|
| 2026-09-11 | Project scaffold (Expo + shared libraries) | `0c05d76` |
| 2026-10-10 | Backend rewritten from Express to FastAPI with Alembic migrations | `63a883e` |
| 2026-10-10 | Listings, search, photo upload (Phase 2) | `3501649` |
| 2026-10-10 | Roommates, messaging, moderation, AI assistant, maps, recommendations | `4be76a2` |
| 2026-10-10/11 | Deployment setup; cleanup; code comments; software design document | `4b4035c`, `5eeca16`, `7a173ec`, `87b5704` |
| 2026-11-07 | UX redesign: guided search, guest browsing, search criteria separate from profile | `4f86ea2` |
| 2026-11-18 | Home feed, three tabs, header menu; recommendations on Home; map fix | `836b4c6`, `30b7fc2` |
| 2026-12-06 | Rental journey (viewings, applications, contracts, payments, reviews) and trust features (verification, duplicate-photo guard, maintenance) | `3afb0cb` |

### Technical challenges overcome
1. **Backend migration without breaking users.** The Express server was replaced by FastAPI. Passwords hashed by the old `bcryptjs` silently cut at 72 bytes, while Python's `bcrypt` raises an error for longer input, so `security.py` truncates to 72 bytes to keep existing hashes valid (important for long Kurdish and Arabic passwords, 2 bytes per letter).
2. **Overwhelming first version.** The supervisor's feedback (three rounds, `docs/UX-REDESIGN.md`) led to guest browsing, step-by-step searches and search criteria that never change the profile.
3. **Map bug.** The Find Apartment map stayed grey and logged `layerPointToLatLng` because the visible area was computed from circle layers before the map had a start position. Fixed in `leafletHtml.ts` by setting a starting view first and computing bounds from plain coordinates.
4. **Client and server drift.** One OpenAPI file generates the client; `test_contract.py` fails if the server lacks an operation, and responses are validated against the spec's JSON schemas.
5. **Duplicate-photo false positive.** While testing the photo guard, the first implementation also blocked an honest owner because a thief's *uploaded copy* existed. The fix counts only copies that are *attached to another user's listing* (`check_photos` in `listings.py`). This was found by an automated test (`test_copied_photo_is_blocked`).
6. **Feedback-driven scope growth.** At the end of the project the instructor asked for real-user transaction features; the rental journey was added as five tables and 22 endpoints (a further three tables and 8 endpoints followed for trust and maintenance), without changing the existing API.

### Critical algorithms and patterns
**(a) Explainable roommate compatibility (`matching.py`).** Each factor yields a fit value from 0 to 1, multiplied by a fixed weight. Weights sum to 100 (Table 3.4: budget 25, cleanliness 15, situation 10, area 10, sleep 10, smoking 10, move-in 5, guests 5, study noise 5, pets 3, cooking 2). Traits a student explicitly asks for in a search count double, and a clear clash on one is a "dealbreaker" that hides the candidate. The score is divided by the weights actually used, so it stays between 0 and 100, and every strong match or clash is returned as a reason string.
```python
def add(weight, value, reason, good=0.75, bad=0.0, asked=False):
    if asked: weight *= 2          # requested traits count double
    points += weight * value       # value is 0..1
    total += weight                # normalised at the end to 0-100
```

**(b) Contract activation (`routers/rental.py`, `_activate`).** When both signatures exist, one transaction (i) marks the contract active, (ii) generates the payment schedule (a deposit row and one rent row per month; the first rent is due on the start date, later ones on the chosen day), (iii) sets the listing to `rented`, and (iv) rejects all other open applications and notifies those students. Doing this in one commit guarantees the home cannot be rented twice.
```python
await session.execute(update(m.Listing).where(m.Listing.id == c.listing_id).values(status="rented"))
for other in open_applications_for_same_listing:
    other.status = "rejected"
    await notify(session, c.owner_id, other.student_id, c.listing_id, "This home has just been rented to someone else.")
```

**(c) Notification through chat (`notify`).** Each rental step reuses the existing messaging system: find the one conversation between two users (or create it), insert a message, update `last_message_at`. This gave unread badges and history without a separate notification service, and respects blocks.

**(d) Authentication and authorization.** `require_auth` reads the bearer token, verifies the HS256 signature and expiry (7 days) and returns the user id; `active_user` rejects deleted or banned users; rental endpoints load the record and return 404 for non-participants so existence is not leaked. The login endpoint is rate limited (5 per 15 minutes per IP).

**(e) Duplicate-photo guard.** On upload, the SHA-256 of the bytes is stored. When a listing is saved, any submitted photo whose hash equals a photo attached to a different user's listing causes a 400 `DUPLICATE_PHOTO` error. Reusing your own photo is allowed.

### Sequence diagram of the rental journey (Fig. 3.6)
```mermaid
sequenceDiagram
  actor S as Student
  actor O as Owner
  participant API as Sakan API
  participant DB as PostgreSQL
  S->>API: POST /viewings
  API->>DB: insert viewing (pending) + chat message
  O->>API: POST /viewings/{id}/respond (confirm)
  S->>API: POST /applications
  O->>API: POST /applications/{id}/decision (accept)
  O->>API: POST /contracts
  API->>DB: insert contract (pending_signature), terms generated
  O->>API: POST /contracts/{id}/sign
  S->>API: POST /contracts/{id}/sign
  API->>DB: contract active, listing rented, payments created, other applicants rejected
  S->>API: POST /payments/{id}/report
  O->>API: POST /payments/{id}/confirm
  API->>DB: status paid, receipt number
  S->>API: POST /reviews
```

---

# Chapter 4: Testing, findings and evaluation

*This chapter describes how the system was tested, shows what each screen and feature does, and evaluates the results against the objectives.*

## 4.1 Testing and verification

### Strategy
- **Automated backend tests (pytest).** Each test starts a real PostgreSQL database named `*_test`, rebuilds the schema from the Alembic migrations, and calls the real FastAPI application through the TestClient, so tests cover routing, validation, authorization, business rules and SQL together (integration style). Tables are truncated before each test.
- **Contract tests.** `test_contract.py` checks that every operation in the OpenAPI file exists on the server and that real responses validate against the spec schemas.
- **Manual / UAT.** The repo has no frontend tests. Screens were exercised manually in the web build (`docs/UX-REDESIGN.md` sections on "Trying it by hand"). `[NEEDS INPUT: UAT with real students and owners, participants, tasks, feedback]`.

### Real results (run on 2026-12-06)
Command: `pytest` in `artifacts/api-server`. Result: **134 passed in 62.70 s, 0 failed.**

**Table 4.1: tests per file (counted from the run)**
| File | Tests | Area |
|---|---|---|
| `test_auth.py` | 21 | register, login, validation, limiter |
| `test_profile.py` | 10 | profile and places |
| `test_listings.py` | 25 | create, edit, search, filters, status, photos |
| `test_guest_access.py` | 7 | guest vs signed-in access |
| `test_roommates.py` | 15 | roommate profile, search, preview |
| `test_matching.py` | 9 | compatibility scoring |
| `test_recommendations.py` | 4 | ranked recommendations |
| `test_messaging.py` | 7 | chats, unread, paging, blocking |
| `test_moderation.py` | 7 | reports, admin actions, feedback |
| `test_assistant.py` | 8 | AI assistant parsing and flow |
| `test_contract.py` | 7 | OpenAPI contract conformance |
| `test_rental.py` | 9 | viewing, application, contract, payment, review |
| `test_trust.py` | 5 | verification, photo guard, maintenance |
| **Total** | **134** | |

### Test case table (Table 4.2)
"Actual result" is filled only where an automated test actually ran and passed. Rows marked `[RUN MANUALLY]` need a person on a device.

| ID | Feature | Input / steps | Expected result | Actual result | Pass/Fail |
|---|---|---|---|---|---|
| TC01 | Register student | Valid name, email, +964 phone, password, university | Account created, token returned | Automated (`test_auth.py`) passed | Pass |
| TC02 | Register validation | Bad phone format or weak password | Friendly 400 error | Automated (`test_auth.py`) passed | Pass |
| TC03 | Login rate limit | 6 wrong logins from one IP | First 5 return 401, the 6th returns 429 | Automated (`test_auth.py`) passed | Pass |
| TC04 | Guest browsing | Open listing list without token | Listings visible; owner name shortened; no phone | Automated (`test_guest_access.py`) passed | Pass |
| TC05 | Post listing | Owner submits valid listing with photo | 201, listing visible | Automated (`test_listings.py`) passed | Pass |
| TC06 | Search filters | Filter by price, type, amenities, distance | Only matching listings, sorted | Automated (`test_listings.py`) passed | Pass |
| TC07 | Roommate compatibility | Two profiles with known traits | Score 0-100 with reasons; dealbreaker hides | Automated (`test_matching.py`, `test_roommates.py`) passed | Pass |
| TC08 | Recommendations | Answer budget, area, university, group | Ranked picks with reasons | Automated (`test_recommendations.py`) passed | Pass |
| TC09 | AI assistant | "furnished room near AUIS under 400 dollars" | Filters extracted, real listings returned | Automated (`test_assistant.py`) passed | Pass |
| TC10 | Messaging | Open chat, send, read | Unread count changes, one chat per pair | Automated (`test_messaging.py`) passed | Pass |
| TC11 | Block user | Block, then message | 403 BLOCKED | Automated (`test_messaging.py`) passed | Pass |
| TC12 | Report and ban | Report listing; admin resolves | Status updated; ban blocks login actions | Automated (`test_moderation.py`) passed | Pass |
| TC13 | Request viewing | Student requests future time | 201 pending; owner count +1; chat message | Automated (`test_rental.py::test_viewing_flow`) passed | Pass |
| TC14 | Viewing rules | Past time, duplicate, owner requesting | 400/409/403 | Automated (`test_rental.py`) passed | Pass |
| TC15 | Apply to rent | Valid application; duplicate; too many occupants | 201; 409; 400 | Automated (`test_rental.py::test_application_rules`) passed | Pass |
| TC16 | Create contract | Accepted application; unaccepted | 201 with generated terms; 400 | Automated (`test_rental.py`) passed | Pass |
| TC17 | Sign contract | Owner and student sign | Active; listing rented; others rejected; payments created | Automated (`test_rental.py::test_signing_activates...`) passed | Pass |
| TC18 | Payment flow | Tenant reports, owner confirms | `reported` then `paid` with receipt `SKN-...`; roles enforced | Automated (`test_rental.py::test_payment_flow...`) passed | Pass |
| TC19 | Reviews | Review after signing; duplicate; rating 9 | 201; 409; 400; averages correct | Automated (`test_rental.py::test_reviews...`) passed | Pass |
| TC20 | Verification | Owner uploads doc; admin approves | Badge true in trust profile; non-admin gets 403 | Automated (`test_trust.py::test_verification_flow`) passed | Pass |
| TC21 | Duplicate photo | Second user uploads identical photo to a listing | 400 `DUPLICATE_PHOTO`; own reuse allowed | Automated (`test_trust.py`) passed | Pass |
| TC22 | Maintenance | Tenant files; owner marks fixed | Open, then fixed; chat notified; owner badge | Automated (`test_trust.py::test_maintenance_flow`) passed | Pass |
| TC23 | API contract | Compare spec and server | Every operation implemented | Automated (`test_contract.py`) passed | Pass |
| TC24 | Mobile UI end-to-end on a real Android phone | Complete the journey in the app | Screens work, no crashes | `[RUN MANUALLY]` | `[ ]` |
| TC25 | Map view of listings | Open Find Apartment, switch to Map | Tiles load, pins shown | `[RUN MANUALLY]` | `[ ]` |
| TC26 | Android back button in wizards | Press hardware back | Goes to previous step | `[RUN MANUALLY]` (documented as untested) | `[ ]` |

In addition, a live end-to-end run against the running development server (a script calling the API for the whole journey, from viewing to review, plus verification, maintenance and the photo guard) completed as expected on 2026-12-06. This is evidence for the report but should be repeated by the team and captured as screenshots.

## 4.2 Project findings: screenshot checklist (user-flow order)
Capture each screen with realistic data (the seed script creates 25 listings, 12 roommate profiles; run `python -m app.seed`).

| # | Screen | Caption / description |
|---|---|---|
| 1 | Home feed as guest | Shows every available home without an account, a "Homes picked for you" card and the intro, demonstrating guest-friendly browsing. |
| 2 | Registration (student) | Collects name, +964 phone, password and university; owners skip the university. |
| 3 | Guided apartment search, one step | A step-by-step wizard (budget, area, university, type) that does not change the profile. |
| 4 | Search results, list and map | Results with criteria chips; the map shows pins and the university. |
| 5 | Listing detail | Photos, rent, facts, bills, amenities, map, reviews, owner card with Verified badge, and the buttons "Message owner", "Request a viewing", "Apply to rent". |
| 6 | Request-a-viewing sheet | Day and time chips, in-person or video, note to the owner. |
| 7 | Apply-to-rent sheet | Move-in date, lease length, number of people, introduction. |
| 8 | Chat with safety banner | Shows the notification messages for each step and the "Stay safe" reminder. |
| 9 | My rentals, Viewings tab (owner view) | Owner confirms, declines or suggests another time. |
| 10 | My rentals, Applications tab (owner view) | Accept or reject, then "Create contract". |
| 11 | Contract screen, terms and signatures | Generated agreement text, who signed and when, "Sign contract". |
| 12 | Contract screen, payment schedule | Deposit and monthly rent rows with status and "I paid" or "Confirm received". |
| 13 | Receipt state | A paid row showing receipt number `SKN-...`. |
| 14 | Review form and listing rating | Star rating and comment; average rating on the listing page. |
| 15 | Report a problem form | Category, title, details, photo; tenant view. |
| 16 | My rentals, Issues tab (owner) | Mark seen, being fixed, fixed. |
| 17 | Find Roommate and roommate detail | Compatibility score with highlights and conflicts. |
| 18 | Recommendations result | "Pick #1, #2" with reasons. |
| 19 | AI assistant | Free-text question and returned filters and listings. |
| 20 | Get verified screen | Choose document photo, status after review. |
| 21 | Admin dashboard, Verification and Reports tabs | Queue of documents with Approve and Reject; reports with actions; stats. |
| 22 | Post a listing form | Photo upload, map pin, amenities. |
| 23 | Terminal with the 134 passing tests | Evidence for Section 4.1. |
| 24 | API documentation page (`/api/docs`) | Shows the 71 documented operations. |

## 4.3 Analysis and evaluation

### Strengths
- **Complete workflow.** The journey from search to signed lease, payment tracking and review runs end to end, shown by the integration tests and the live run.
- **Reliability of the backend.** 134 of 134 tests pass against a real PostgreSQL database; authorization rules (non-participants get 404, wrong role 403) are tested.
- **Maintainability.** One OpenAPI contract with generated client; consistent error envelope; versioned migrations (0001-0005); every backend file has explanatory comments.
- **Usability.** Guest browsing, guided search, explanations for recommendations and matches, and plain-language errors.
- **Resilience.** The AI assistant degrades to a rule parser without an API key or network.
- **Portability.** One codebase for Android, iOS and web; Docker deployment.

### Weaknesses and limitations (honest)
- **No frontend test suite and no measured user evaluation.** UI correctness is verified only by compilation, type checks and manual runs. `[NEEDS INPUT: UAT]`
- **No performance measurements.** There are no load tests or response-time numbers.
- **Polling instead of push.** Chat polls every 4 s, lists every 10-30 s; this raises server load and delays notifications. No email, SMS or push messages.
- **In-memory login limiter** is lost on restart and does not work across several server instances; public endpoints have no rate limits (documented in `UX-REDESIGN.md`).
- **Images stored in PostgreSQL** (simple, but increases database size); identity documents are stored the same way, without encryption at rest.
- **Contract is a record, not a legally binding document;** signing is a typed name. No PDF export, no identity binding beyond the account.
- **Payments are self-reported and owner-confirmed;** no payment gateway; no automatic reminders.
- **Duplicate-photo detection is exact only.**
- **Single-language UI** (English) despite Kurdish and Arabic user base.
- **Dates and times** in the app use the device's time zone; the viewing sheet offers fixed time slots rather than the owner's real availability.
- **Time-based expiry of old listings** is not automatic; only a warning after 30 days.
- **Authorship in git** shows one human author account; `[NEEDS INPUT: confirm contribution split]`.

### What we would do differently
Introduce Redis-backed rate limiting and a task queue for reminders; use object storage for photos and documents; add owner availability slots; add automated UI tests (for example Maestro or Detox); add Kurdish and Arabic strings and right-to-left layout; integrate a local payment provider; generate contract PDFs.

### Validation of each objective
| Objective | Validation evidence |
|---|---|
| O1 | `test_auth.py`, `test_guest_access.py`, `test_profile.py`: 38 tests passing. |
| O2 | `test_listings.py`: 25 tests passing. |
| O3 | Search and filter tests in `test_listings.py`; map and wizards verified manually in the web build; `[RUN MANUALLY]` on device. |
| O4 | `test_matching.py` (9), `test_roommates.py` (15) passing. |
| O5 | `test_messaging.py` (7) passing; used by all notifications. |
| O6 | `test_assistant.py` (8) passing (rule parser; OpenAI path needs a key, `[NEEDS INPUT: tested with a key?]`). |
| O7 | `test_recommendations.py` (4) passing. |
| O8 | `test_moderation.py` (7) passing. |
| O9 | `test_rental.py` (9) passing; live end-to-end run completed. |
| O10 | `test_trust.py` (5) passing; live run completed. |
| O11 | `test_contract.py` (7) passing; typecheck of the app passes. |
| O12 | Dockerfile and `render.yaml` exist; `[NEEDS INPUT: was it deployed? URL?]`. |

---

# Chapter 5: Conclusion and recommendations

*This chapter summarises what was achieved, maps results to the objectives, and proposes future improvements.*

## 5.1 Conclusion
Sakan is a working student housing platform with a React Native client, a FastAPI service, a PostgreSQL database of 24 tables, 71 documented API operations and 134 passing automated tests. It started as a search-and-chat application and, after feedback that it was too basic for real users, was extended with a full rental workflow and trust features. The main contribution is the combination of local student context, explainable matching and recommendations, and a transaction workflow suited to individual landlords.

### Objectives vs. outcomes (Table 5.1)
| Objective | Status | Evidence |
|---|---|---|
| O1 Accounts and guest mode | Fully met | Code and 38 tests. |
| O2 Listings management | Fully met | 25 tests. |
| O3 Guided search, list and map | Largely met; **Partially** until verified on a real device | Backend tests; UI manual only. |
| O4 Roommate matching | Fully met | 24 tests. |
| O5 Messaging | Fully met (polling, not real-time) | 7 tests. |
| O6 AI assistant | Fully met for rule parser; OpenAI path `[NEEDS INPUT]` | 8 tests. |
| O7 Recommendations | Fully met | 4 tests. |
| O8 Moderation | Fully met | 7 tests. |
| O9 Rental transaction | Mostly met; **Partially** because payments are tracking-only and contracts are not legally verified or exported as PDF | 9 tests, live run. |
| O10 Trust features | Mostly met; **Partially** (exact duplicate detection only, no phone OTP) | 5 tests. |
| O11 Single API contract | Fully met | 7 tests. |
| O12 Deployability | Partially met until deployment is confirmed `[NEEDS INPUT]` | Docker and Render files. |

### Limiting factors and lessons for future teams
- Start user testing early; our evaluation relies on automated tests because UAT is not yet done `[NEEDS INPUT]`.
- Feedback arrived in rounds and changed the scope; a single API contract and a strong test suite made late changes safe.
- A contract-first approach (OpenAPI to generated client) removed most client-server mismatches.
- Real-device testing and a frontend test suite should be planned from the start.
- Document legal requirements for digital agreements before building them.

## 5.2 Future work
- **Product:** owner availability calendars; saved searches and alerts (the `favorites` table already exists); contract PDF export and optional notary workflow; in-app reminders for rent due; Kurdish and Arabic UI with right-to-left layout.
- **Payments:** integrate a local provider (for example FIB or ZainCash) with webhooks; deposit escrow.
- **Scalability:** Redis for rate limiting and caching; WebSockets or push for chat and notifications; object storage and a CDN for images; read replicas.
- **Security:** encryption at rest for identity documents with retention rules; rate limits on public endpoints; refresh tokens and token revocation; audit log of contract events; perceptual hashing to catch altered duplicate photos; two-factor or SMS verification.
- **Quality:** frontend and end-to-end tests; load tests with measured response times; accessibility review; analytics for UAT.

---

# References (IEEE, draft)
> Every entry must be checked (`[VERIFY]`) before use. The "Cite in" note says where to place the in-text citation; delete the note in the final report. Fill in "accessed" dates yourself.

[1] Expo, "Expo documentation," Expo. [Online]. Available: https://docs.expo.dev. [Accessed: `[date]`]. `[VERIFY]` *Cite in 2.2 (stack), 3.2.*
[2] Meta Platforms, Inc., "React Native documentation," [Online]. Available: https://reactnative.dev. `[VERIFY]` *Cite in 2.2.*
[3] S. Ramirez, "FastAPI documentation," [Online]. Available: https://fastapi.tiangolo.com. `[VERIFY]` *Cite in 2.2, 3.2.*
[4] SQLAlchemy Authors, "SQLAlchemy 2.0 documentation," [Online]. Available: https://docs.sqlalchemy.org. `[VERIFY]` *Cite in 2.2, 3.2.*
[5] PostgreSQL Global Development Group, "PostgreSQL documentation," [Online]. Available: https://www.postgresql.org/docs/. `[VERIFY]` *Cite in 2.2, 3.2 (ERD).*
[6] OpenAPI Initiative, "OpenAPI Specification v3.1.0," [Online]. Available: https://spec.openapis.org/oas/v3.1.0. `[VERIFY]` *Cite in 2.2, 3.2 (contract-first).*
[7] TanStack, "TanStack Query documentation," [Online]. Available: https://tanstack.com/query. `[VERIFY]` *Cite in 2.2.*
[8] M. Jones, J. Bradley and N. Sakimura, "JSON Web Token (JWT)," IETF, RFC 7519, May 2015. `[VERIFY]` *Cite in 3.1 NFR security, 3.3(d).*
[9] N. Provos and D. Mazieres, "A future-adaptable password scheme," in *Proc. USENIX Annu. Tech. Conf.*, 1999. `[VERIFY: pages]` *Cite in 3.1 NFR security.*
[10] R. T. Fielding, "Architectural styles and the design of network-based software architectures," Ph.D. dissertation, Univ. California, Irvine, CA, USA, 2000. `[VERIFY]` *Cite in 3.2 (REST).*
[11] K. Beck *et al.*, "Manifesto for Agile Software Development," 2001. [Online]. Available: https://agilemanifesto.org. `[VERIFY]` *Cite in 2.2 methodology.*
[12] OpenAI, "API reference: chat completions," [Online]. Available: https://platform.openai.com/docs. `[VERIFY]` *Cite in 2.2 and 3.3 (assistant).*
[13] Leaflet, "Leaflet: an open-source JavaScript library for interactive maps," [Online]. Available: https://leafletjs.com. `[VERIFY]` *Cite in 2.2.*
[14] OpenStreetMap contributors, "OpenStreetMap," [Online]. Available: https://www.openstreetmap.org. `[VERIFY]` *Cite in 2.2.*
[15] SpareRoom, [Online]. Available: https://www.spareroom.co.uk. `[VERIFY]` *Cite in 2.1 table row 1.*
[16] Roomster, [Online]. Available: `[NEEDS INPUT: URL]`. `[VERIFY]` *Cite in 2.1 row 2.*
[17] Uniplaces / Student.com, [Online]. Available: `[NEEDS INPUT: URL]`. `[VERIFY]` *Cite in 2.1 row 3.*
[18] Regional property portals (for example Bayut, Property Finder, OLX), [Online]. Available: `[NEEDS INPUT: URLs actually used in Iraq]`. `[VERIFY]` *Cite in 2.1 row 4.*
[19] Airbnb, Inc., [Online]. Available: https://www.airbnb.com. `[VERIFY]` *Cite in 2.1 row 6.*
[20] Zillow Group, [Online]. Available: https://www.zillow.com. `[VERIFY]` *Cite in 2.1 row 7.*
[21] `[NEEDS INPUT: 2 to 3 peer-reviewed papers on explainable recommender systems]` *Cite in 2.1 row 8 and 3.3(a).*
[22] `[NEEDS INPUT: 2 to 3 peer-reviewed papers on trust and reputation in online marketplaces]` *Cite in 2.1 row 8 and 3.3(e).*
[23] `[NEEDS INPUT: your own survey, interviews or statistics on student housing in Sulaimani]` *Cite in 1.1.*

---

# Appendices (suggested)
- **Appendix A: Configuration and setup.** Environment variables table from `docs/DEPLOYMENT.md`, README getting-started commands, `render.yaml`, `eas.json`.
- **Appendix B: Full database schema.** The 24 tables with columns and constraints; the five Alembic migration files; the ERD at full size.
- **Appendix C: Test logs.** Output of `pytest` (134 passed in 62.70 s), per-file counts, and the live end-to-end run output.
- **Appendix D: API reference.** Table of the 71 operations grouped by tag (health 1, auth 2, profile 2, places 2, listings 8, photos 2, roommates 6, messaging 10, moderation 7, assistant 1, rental 22, trust 5, maintenance 3); or screenshots of `/api/docs`.
- **Appendix E: Software design document.** `docs/Sakan-Software-Design.pdf` and `docs/Sakan-Architecture-Diagrams.pdf` (CRC cards, UML, sequence diagrams), and `docs/UX-REDESIGN.md` (three feedback rounds).
- **Appendix F: Demo video link.** Google Drive folder `[NEEDS INPUT: link]`.
- **Appendix G: Contribution statement.** `[NEEDS INPUT: who did what]`.

---

# Demo video plan (5 to 7 minutes, every member speaks)

**Assumption:** four presenters, called A, B, C and D. `[NEEDS INPUT: number of members and names; re-split the time evenly if different.]` Total target: **6 min 40 s**. Each part contains a short problem or objective line, a live demo, a usefulness statement and one technical point, so each student is graded on all four criteria.

## Preparation checklist
1. Start the database, API and app (`README.md` "Getting started"); run the seed script for 25 listings and 12 roommate profiles.
2. Create these accounts before recording: one **student** (A's account), one **owner** (B's account), one **admin**, and optionally a second student. Keep two devices or two browser windows so the student and owner views are visible side by side.
3. Pre-upload three photos and one ID document photo; pre-post one listing as the owner so the main flow does not wait for uploads.
4. Zoom the browser or use a phone frame; hide the notification bar; close other tabs; write down the owner's email and the student's email to type slowly.
5. Rehearse once with a timer. Record each part with the speaker visible (camera on) or introduce them on screen.

## Timed script

### 0:00 to 1:40, Student A: problem, objectives, guest experience
- **Screen:** Home feed as a guest, then Find Apartment wizard, results list and map, and a listing page.
- **Say (problem, criterion 1):** "Hello, we are the Sakan team, from the American University of Iraq, Sulaimani, supervised by Dr. Hoger Mahmud. Students who move to Sulaimani often find rooms through social-media posts. There is no structure, no way to check who is real, and nothing to support the agreement after the first message. Our objectives are to help students find housing and roommates, and to complete the rental safely inside one app."
- **Do (criterion 2/3):** On the Home feed, show that anyone can browse without an account. Tap Find Apartment, answer two steps (budget, area), show results and switch to the Map. Open a listing: point out photos, rent, distance to the university, the owner's Verified badge and rating.
- **Say (technical, criterion 4):** "The app is React Native with Expo, so one codebase runs on Android, iOS and web. It talks to a FastAPI backend and a PostgreSQL database through one OpenAPI contract that generates the client code."

### 1:40 to 3:10, Student B: viewing, application, chat (student side) and recommendations
- **Screen:** Student account on the listing page, sheets, chat, recommendations.
- **Say:** "Now I will rent as a student. First, I want to see the home."
- **Do:** Log in as the student. On the listing, tap "Request a viewing", choose tomorrow at 17:00, in person, send. Show the chat message with the "Stay safe" banner. Then tap "Apply to rent": move-in date, six months, one person, a short introduction, send. Briefly open "Homes picked for you" and show the reasons ("In your budget", "Near your university").
- **Say (usefulness):** "Everything the owner needs arrives in their chat and in one place, My rentals, so nothing is lost in a long message thread."
- **Say (technical):** "Recommendations use a transparent score: budget fit, area, distance to your university, freshness and group size, and the app shows the reasons rather than a bare number."

### 3:10 to 4:50, Student C: owner side, contract, payment
- **Screen:** Owner account (second window), My rentals tabs, contract screen, payment rows.
- **Say:** "I am the owner. I have a viewing request and an application waiting."
- **Do:** Show the menu badge count. In Viewings, tap Confirm. In Applications, tap Accept, then "Create contract". Open the contract: read the generated agreement. Type the owner's name and Sign. Switch to the student window, sign as the student. Show that the status becomes Active and that the payment schedule appears: deposit plus monthly rent. As the student tap "I paid" (cash); as the owner tap "Confirm received" and point at the receipt number.
- **Say (usefulness):** "The contract text is generated from the listing and application, both sides sign in the app, and every payment has a confirmed receipt."
- **Say (technical):** "When the second signature arrives, one database transaction activates the contract, marks the home as rented, rejects other applicants and builds the payment schedule, so a home cannot be rented twice."

### 4:50 to 6:20, Student D: trust, maintenance, admin, tests
- **Screen:** Student contract page, Issues tab, Get verified, admin dashboard, terminal.
- **Do:** As the tenant, tap "Report a problem", choose Plumbing, "Leaking tap", add a photo, send. As the owner open the Issues tab and tap "Mark fixed". Show the Reviews form and leave five stars; show the rating on the listing. Open Get verified, upload the ID photo; switch to the admin dashboard, open the Verification tab, approve; show the Verified badge on the owner.
- **Say (usefulness):** "After moving in, problems are tracked until fixed. Reviews, verification badges and a duplicate-photo guard help students trust listings."
- **Say (technical, criterion 4):** "Photos are fingerprinted with SHA-256, so a photo copied from another person's listing is rejected. The backend is covered by 134 automated tests that run against a real PostgreSQL database, and all of them pass."
- **Do:** Show the terminal with `pytest` finishing with "134 passed".

### 6:20 to 6:40, all four together: conclusion
- **Screen:** Home screen or the API docs page.
- **Say (each one sentence):** A: "Sakan helps students find homes and roommates." B: "It guides the student through viewing and application." C: "It gives owners contracts and payment records." D: "Next we would add online payments, Kurdish and Arabic, and real-user testing. Thank you."

## Tips for grading criteria
- **Criterion 1 (introduction):** keep the problem to two sentences and name the objectives out loud.
- **Criterion 2 (working prototype):** show only real, working screens; avoid scrolling through empty screens.
- **Criterion 3 (usefulness):** after each demo step say what problem it solves.
- **Criterion 4 (technical challenge):** each student mentions one technical point (OpenAPI contract, transparent scoring, atomic activation, photo hash plus tests).
- Every member must appear on camera and speak; do not cut anyone out in editing.

---

# Items that still need your input
1. Team: names, IDs, roles, per-person contributions; faculty name; number of presenters.
2. Problem background: real statistics, survey, interviews on housing in Sulaimani.
3. Literature review: verify every competitor claim in the comparison table and every reference; find peer-reviewed papers (recommender, trust, roommate matching).
4. Real UAT: participants, tasks, feedback, measurements.
5. Evidence on devices: real Android test, map view, hardware back button.
6. Whether the app and API were deployed (URL), and whether the OpenAI path was tested with a key.
7. Constraints (time, budget, hardware); methodology practices (sprints, tools); design tools (for example Figma).
8. Legal review of the contract template, if claimed.
9. Screenshots (checklist 4.2) and the demo video link.
