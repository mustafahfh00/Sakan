"""Fill an empty development database with sample data.

    SEED_ADMIN_PASSWORD=... python -m app.seed

Does nothing if any user already exists.

What it creates: universities and neighborhoods of Sulaimani (in 3 languages), 1 admin,
5 owners, 15 students, sample listings with photos, 12 roommate profiles, 3 chats, 2 reports.
Note: the demo owner/student accounts get a RANDOM password here (so nobody can log in
with them on a real server). On the laptop they were given "demo-pass-123" separately.
"""

import asyncio
import logging
import os
import secrets
import uuid

from sqlalchemy import insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from .config import database_url_from_env
from .database import create_engine, create_session_factory
from .models import (
    Conversation,
    ConversationParticipant,
    Listing,
    ListingPhoto,
    Message,
    Neighborhood,
    Report,
    RoommateProfile,
    University,
    User,
)
from .security import hash_password

logger = logging.getLogger("sakan.seed")

# (English name, Kurdish name, Arabic name, short name, latitude, longitude)
UNIVERSITIES = [
    ("American University of Iraq, Sulaimani", "زانکۆی ئەمریکی لە عێراق - سلێمانی", "الجامعة الأمريكية في العراق - السليمانية", "AUIS", 35.5585, 45.4388),
    ("University of Sulaimani", "زانکۆی سلێمانی", "جامعة السليمانية", "UoS", 35.5575, 45.3825),
    ("Sulaimani Polytechnic University", "زانکۆی تەکنیکی سلێمانی", "جامعة السليمانية التقنية", "SPU", 35.5645, 45.4275),
    ("Komar University of Science and Technology", "زانکۆی کۆمار بۆ زانست و تەکنەلۆژیا", "جامعة كومار للعلوم والتكنولوجيا", "KUST", 35.572, 45.425),
    ("University of Human Development", "زانکۆی گەشەپێدانی مرۆیی", "جامعة التنمية البشرية", "UHD", 35.5245, 45.355),
    ("Cihan University – Sulaimaniya", "زانکۆی جیهان - سلێمانی", "جامعة جيهان - السليمانية", "Cihan", 35.586, 45.423),
]

NEIGHBORHOODS = [
    ("Salim Street", "شەقامی سالم", "شارع سالم", 35.562, 45.435),
    ("Raparin", "ڕاپەڕین", "رابرين", 35.553, 45.409),
    ("Bakhtiari", "بەختیاری", "بختياري", 35.574, 45.426),
    ("Azadi", "ئازادی", "آزادي", 35.565, 45.438),
    ("Sarchinar", "سەرچنار", "سەرچنار", 35.535, 45.365),
    ("Kani Askan", "کانی ئاسکان", "كاني اسكان", 35.582, 45.414),
    ("Shorish", "شۆڕش", "شۆڕش", 35.56, 45.43),
    ("Ibrahim Pasha", "ئیبراهیم پاشا", "إبراهيم باشا", 35.568, 45.432),
    ("Tooi Malik", "تووی مەلیک", "طوي ملك", 35.55, 45.42),
    ("Qularaisi", "قولاڕەسی", "قولارەسي", 35.548, 45.398),
    ("Rizgari", "ڕزگاری", "رزگاري", 35.578, 45.435),
    ("Zargata", "زەرگەتە", "زەرگەتە", 35.545, 45.385),
    ("Goizha", "گۆیژە", "گويژە", 35.587, 45.445),
    ("Hawari Shar", "هاواری شار", "هاواري شار", 35.571, 45.407),
    ("Kurdsat", "کوردسات", "كوردسات", 35.56, 45.402),
    ("German Village", "گەرمان ڤیلەج", "القرية الألمانية", 35.59, 45.435),
    ("Sarwari", "سەروەری", "سەروەري", 35.533, 45.398),
]

# title, description, type, rent, bedrooms, bathrooms, floor, furnished, max occupants,
# gender preference, neighborhood, bills included, amenities
LISTINGS = [
    ("Sunny two-bedroom near AUIS", "Bright, furnished apartment with a separate kitchen and a small balcony. A short drive from the university.", "apartment", 650000, 2, 1, 3, "yes", 3, "any", "Goizha", ["water"], ["AC", "heating", "washing_machine", "kitchen", "balcony"]),
    ("Private room on Salim Street", "Quiet private room in a shared student apartment. Generator and internet are available.", "private_room", 250000, 1, 1, 2, "yes", 1, "female", "Salim Street", ["generator", "internet"], ["AC", "washing_machine", "internet", "security"]),
    ("Family apartment in Raparin", "Well-kept two-bedroom apartment with good natural light and easy access to shops.", "apartment", 500000, 2, 1, 1, "partial", 4, "any", "Raparin", ["water"], ["heating", "kitchen", "parking"]),
    ("Shared room close to SPU", "One bed available in a clean shared apartment. Ideal for a student who prefers a calm home.", "shared_room", 180000, 1, 1, 2, "yes", 2, "male", "Hawari Shar", ["internet"], ["AC", "kitchen", "internet"]),
    ("Modern studio in Bakhtiari", "Compact furnished studio with a private bathroom, kitchen corner, and elevator access.", "private_room", 350000, 1, 1, 5, "yes", 1, "any", "Bakhtiari", ["water"], ["AC", "heating", "elevator", "security"]),
    ("Three-bedroom home near Azadi", "Spacious apartment with generator service and room for a small student group.", "apartment", 800000, 3, 2, 4, "partial", 5, "any", "Azadi", ["generator"], ["AC", "heating", "kitchen", "parking", "balcony"]),
    ("Student room in Sarchinar", "Furnished room in a shared flat. Water and internet are included in the rent.", "private_room", 220000, 1, 1, 1, "yes", 1, "female", "Sarchinar", ["water", "internet"], ["washing_machine", "kitchen", "internet"]),
    ("Quiet apartment near Kani Askan", "Two bedrooms, secure entry, and a practical layout close to local transport.", "apartment", 550000, 2, 1, 2, "no", 3, "any", "Kani Askan", ["water"], ["heating", "kitchen", "security"]),
    ("Shared room for two students", "Affordable shared room with generator power and a furnished common area.", "shared_room", 150000, 1, 1, 3, "yes", 2, "male", "Shorish", ["generator"], ["AC", "washing_machine", "kitchen"]),
    ("Bright apartment in Ibrahim Pasha", "Two-bedroom apartment with balcony and a washing machine. Available next month.", "apartment", 600000, 2, 2, 3, "partial", 4, "any", "Ibrahim Pasha", ["water", "internet"], ["AC", "heating", "washing_machine", "balcony"]),
    ("Private room by Tooi Malik", "Simple, tidy room in a shared home. The owner lives nearby and keeps the building secure.", "private_room", 200000, 1, 1, 1, "partial", 1, "male", "Tooi Malik", ["water"], ["kitchen", "security"]),
    ("Family-sized apartment in Qularaisi", "Three bedrooms, two bathrooms, and a large kitchen. Generator service is included.", "apartment", 900000, 3, 2, 2, "no", 6, "any", "Qularaisi", ["generator", "water"], ["heating", "kitchen", "parking"]),
    ("Furnished room in Rizgari", "A clean private room for a student, with internet and water included.", "private_room", 275000, 1, 1, 4, "yes", 1, "female", "Rizgari", ["water", "internet"], ["AC", "elevator", "internet"]),
    ("Goizha apartment with a view", "Comfortable two-bedroom home with a balcony and open views toward the hills.", "apartment", 700000, 2, 1, 5, "yes", 4, "any", "Goizha", ["water"], ["AC", "heating", "elevator", "balcony", "security"]),
    ("Shared student flat in Kurdsat", "One room available in a relaxed shared apartment. Kitchen and laundry are ready to use.", "shared_room", 175000, 1, 1, 2, "partial", 2, "female", "Kurdsat", ["internet"], ["washing_machine", "kitchen", "internet"]),
    ("Room near German Village", "Private furnished room in a quiet part of the city, with secure building access.", "private_room", 300000, 1, 1, 1, "yes", 1, "any", "German Village", ["water"], ["AC", "heating", "security"]),
    ("Affordable flat in Sarwari", "Two-bedroom unfurnished apartment with a practical kitchen and nearby shops.", "apartment", 420000, 2, 1, 2, "no", 3, "any", "Sarwari", [], ["heating", "kitchen", "parking"]),
    ("Azadi private room with internet", "Furnished room in a shared apartment. Internet and generator access are included.", "private_room", 280000, 1, 1, 3, "yes", 1, "male", "Azadi", ["generator", "internet"], ["AC", "washing_machine", "internet"]),
    ("Two-bedroom in Hawari Shar", "Partly furnished home with two bedrooms, a balcony, and a bright sitting room.", "apartment", 575000, 2, 1, 3, "partial", 4, "any", "Hawari Shar", ["water"], ["AC", "heating", "kitchen", "balcony"]),
    ("Shared room near the university area", "Two beds in a student home with internet access and a shared kitchen.", "shared_room", 160000, 1, 1, 1, "yes", 2, "female", "Raparin", ["internet"], ["washing_machine", "kitchen", "internet"]),
    ("Top-floor apartment in Bakhtiari", "Three bedrooms and an elevator-served building. Generator service can be arranged.", "apartment", 850000, 3, 2, 6, "yes", 5, "any", "Bakhtiari", ["water"], ["AC", "heating", "elevator", "balcony", "parking"]),
    ("Simple private room on Salim Street", "Affordable room in a shared flat close to groceries and public transport.", "private_room", 195000, 1, 1, 2, "partial", 1, "male", "Salim Street", [], ["kitchen", "security"]),
    ("Furnished apartment in Shorish", "Two-bedroom apartment with a furnished living area and washing machine.", "apartment", 625000, 2, 1, 4, "yes", 4, "any", "Shorish", ["generator"], ["AC", "heating", "washing_machine", "kitchen"]),
    ("Private room in a calm family home", "A private furnished room with internet and a shared kitchen. Student tenants welcome.", "private_room", 240000, 1, 1, 1, "yes", 1, "female", "Zargata", ["internet"], ["heating", "kitchen", "internet", "security"]),
    ("Three-bedroom near the city center", "Spacious partly furnished apartment with parking and generator service.", "apartment", 875000, 3, 2, 3, "partial", 5, "any", "Ibrahim Pasha", ["generator"], ["AC", "heating", "kitchen", "parking", "balcony"]),
]

PHOTO_URLS = [
    "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1280&q=70",
    "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1280&q=70",
    "https://images.unsplash.com/photo-1484154218962-a197022b5858?auto=format&fit=crop&w=1280&q=70",
    "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1280&q=70",
]

OWNER_NAMES = ["Dara Ahmed", "Shilan Karim", "Hemn Salih", "Nawzad Omar", "Rojin Mahmood"]
STUDENT_NAMES = [
    "Ava Rahim", "Haval Karim", "Narin Ahmed", "Soran Salih", "Dilan Omar",
    "Aram Mahmood", "Lana Hassan", "Ranj Majid", "Shadman Farhad", "Zhyar Aziz",
    "Yara Abdulrahman", "Kawa Qadir", "Sazan Mohammed", "Bawan Ismail", "Bersin Jamal",
]
ROOMMATE_AREAS = [
    ["Raparin", "Salim Street"],
    ["Bakhtiari", "Azadi"],
    ["Goizha", "Kani Askan"],
    ["Shorish", "Kurdsat"],
    ["Sarchinar", "Rizgari"],
    ["Hawari Shar", "Salim Street"],
]
INTERESTS = [["reading", "coffee", "walking"], ["football", "cooking", "music"], ["art", "study groups", "films"]]


# Inserts all the sample data, in order: places → users → listings + photos →
# roommate profiles → chats + messages → reports.
async def seed(session: AsyncSession, admin_password: str) -> bool:
    """Insert the sample data. Returns False (and changes nothing) if users already exist."""
    if await session.scalar(select(User.id).limit(1)):
        return False

    admin_hash = await hash_password(admin_password, 12)
    sample_hash = await hash_password(secrets.token_hex(32), 10)  # demo accounts can't sign in

    await session.execute(
        pg_insert(University)
        .values([dict(name_en=u[0], name_ckb=u[1], name_ar=u[2], short_name=u[3], lat=u[4], lng=u[5]) for u in UNIVERSITIES])
        .on_conflict_do_nothing(index_elements=["short_name"])
    )
    await session.execute(
        pg_insert(Neighborhood)
        .values([dict(name_en=n[0], name_ckb=n[1], name_ar=n[2], lat=n[3], lng=n[4]) for n in NEIGHBORHOODS])
        .on_conflict_do_nothing(index_elements=["name_en"])
    )
    university_ids = dict((await session.execute(select(University.short_name, University.id))).tuples().all())
    neighborhoods = {n.name_en: n for n in (await session.scalars(select(Neighborhood))).all()}

    # Helper: one user row with a new random id.
    def user(**values: object) -> dict[str, object]:
        return {"id": uuid.uuid4(), "language": "en", **values}

    users = [user(role="admin", full_name="Sakan Demo Admin", email="admin@sakan.app",
                  phone="+964 770 100 0000", password_hash=admin_hash, gender="male")]
    owners = [
        user(role="owner", full_name=name, email=f"owner{i + 1}@demo.sakan.app",
             phone=f"+964 770 110 {i + 1:04d}", password_hash=sample_hash,
             gender="male" if i % 2 == 0 else "female")
        for i, name in enumerate(OWNER_NAMES)
    ]
    students = [
        user(role="student", full_name=name, email=f"student{i + 1:02d}@demo.sakan.app",
             phone=f"+964 770 120 {i + 1:04d}", password_hash=sample_hash,
             gender="female" if i % 2 == 0 else "male",
             university_id=university_ids[UNIVERSITIES[i % len(UNIVERSITIES)][3]],
             bio="University student in Sulaimani looking for a comfortable, respectful place to live.")
        for i, name in enumerate(STUDENT_NAMES)
    ]
    await session.execute(insert(User), users + owners + students)
    owner_ids = [o["id"] for o in owners]
    student_ids = [s["id"] for s in students]

    listings, photos = [], []
    for i, (title, description, kind, rent, beds, baths, floor, furnished, occupants,
            gender_pref, area, bills, amenities) in enumerate(LISTINGS):
        neighborhood = neighborhoods[area]
        listing_id = uuid.uuid4()
        listings.append(dict(
            id=listing_id, owner_id=owner_ids[i % len(owner_ids)], type=kind, title=title,
            description=description, rent_amount=rent, currency="IQD", bills_included=bills,
            deposit=rent, bedrooms=beds, bathrooms=baths, floor=floor, furnished=furnished,
            max_occupants=occupants, gender_preference=gender_pref, neighborhood_id=neighborhood.id,
            address_text=f"{area}, Sulaimani",
            lat=neighborhood.lat + ((i % 3) - 1) * 0.0012,
            lng=neighborhood.lng + ((i % 4) - 1.5) * 0.0011,
            show_exact_location=False, amenities=amenities, available_from="2026-11-01",
        ))
        photos.append(dict(listing_id=listing_id, url=PHOTO_URLS[i % len(PHOTO_URLS)], sort_order=0))
    await session.execute(insert(Listing), listings)
    await session.execute(insert(ListingPhoto), photos)
    listing_ids = [listing["id"] for listing in listings]

    await session.execute(insert(RoommateProfile), [
        dict(
            user_id=student_id, is_active=True,
            situation="have_place" if i % 3 == 0 else "need_place",
            budget_min=150000 + (i % 4) * 50000, budget_max=350000 + (i % 5) * 50000,
            preferred_neighborhood_ids=[neighborhoods[name].id for name in ROOMMATE_AREAS[i % 6]],
            move_in_date="2026-11-01", roommates_wanted=1 + (i % 2),
            sleep_schedule=("early", "late", "flexible")[i % 3], cleanliness=3 + (i % 3),
            smoking=("no", "outside", "yes")[i % 3], guests=("rarely", "sometimes", "often")[i % 3],
            study_noise="quiet" if i % 2 == 0 else "dont_mind",
            cooking=("often", "sometimes", "rarely")[i % 3], pets="ok" if i % 3 == 0 else "no",
            interests=INTERESTS[i % 3],
            bio="Student looking for a considerate roommate and a clean, comfortable home.",
            linked_listing_id=listing_ids[i % len(listing_ids)] if i % 3 == 0 else None,
        )
        for i, student_id in enumerate(student_ids[:12])
    ])

    conversation_ids = [uuid.uuid4() for _ in range(3)]
    await session.execute(insert(Conversation), [
        dict(id=cid, listing_id=listing_ids[i]) for i, cid in enumerate(conversation_ids)
    ])
    await session.execute(insert(ConversationParticipant), [
        dict(conversation_id=cid, user_id=uid)
        for i, cid in enumerate(conversation_ids)
        for uid in (student_ids[i], owner_ids[i])
    ])
    await session.execute(insert(Message), [
        dict(conversation_id=cid, sender_id=student_ids[i], body="Hello, is this place still available?",
             shared_listing_id=listing_ids[i])
        for i, cid in enumerate(conversation_ids)
    ])
    await session.execute(
        update(Conversation).where(Conversation.id.in_(conversation_ids)).values(last_message_at=Conversation.created_at)
    )

    await session.execute(insert(Report), [
        dict(reporter_id=student_ids[0], target_type="listing", target_id=listing_ids[2],
             reason="wrong_price_info", details="The listed monthly amount may need to be confirmed.", status="open"),
        dict(reporter_id=student_ids[1], target_type="user", target_id=student_ids[8],
             reason="other", details="Please review this sample report.", status="open"),
    ])
    await session.commit()
    return True


# Runs when you type `python -m app.seed`: needs SEED_ADMIN_PASSWORD (the admin's password).
async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    admin_password = os.environ.get("SEED_ADMIN_PASSWORD", "")
    if len(admin_password) < 8:
        raise SystemExit("Set SEED_ADMIN_PASSWORD (at least 8 characters) before running the seed.")

    engine = create_engine(database_url_from_env())
    try:
        async with create_session_factory(engine)() as session:
            if await seed(session, admin_password):
                logger.info(
                    "Sakan sample data seeded: 1 admin, %d owners, %d students, %d listings, "
                    "12 roommate profiles, 3 conversations, 2 reports",
                    len(OWNER_NAMES), len(STUDENT_NAMES), len(LISTINGS),
                )
            else:
                logger.info("Sakan seed skipped: users already exist.")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
