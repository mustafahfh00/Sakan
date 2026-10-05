import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { inArray } from "drizzle-orm";
import { db, pool } from "@workspace/db";
import {
  conversationParticipantsTable,
  conversationsTable,
  listingPhotosTable,
  listingsTable,
  messagesTable,
  neighborhoodsTable,
  roommateProfilesTable,
  reportsTable,
  universitiesTable,
  usersTable,
} from "@workspace/db/schema";
import { logger } from "../../lib/logger";

const universities = [
  {
    nameEn: "American University of Iraq, Sulaimani",
    nameCkb: "زانکۆی ئەمریکی لە عێراق - سلێمانی",
    nameAr: "الجامعة الأمريكية في العراق - السليمانية",
    shortName: "AUIS",
    lat: 35.5585,
    lng: 45.4388,
  },
  {
    nameEn: "University of Sulaimani",
    nameCkb: "زانکۆی سلێمانی",
    nameAr: "جامعة السليمانية",
    shortName: "UoS",
    lat: 35.5575,
    lng: 45.3825,
  },
  {
    nameEn: "Sulaimani Polytechnic University",
    nameCkb: "زانکۆی تەکنیکی سلێمانی",
    nameAr: "جامعة السليمانية التقنية",
    shortName: "SPU",
    lat: 35.5645,
    lng: 45.4275,
  },
  {
    nameEn: "Komar University of Science and Technology",
    nameCkb: "زانکۆی کۆمار بۆ زانست و تەکنەلۆژیا",
    nameAr: "جامعة كومار للعلوم والتكنولوجيا",
    shortName: "KUST",
    lat: 35.572,
    lng: 45.425,
  },
  {
    nameEn: "University of Human Development",
    nameCkb: "زانکۆی گەشەپێدانی مرۆیی",
    nameAr: "جامعة التنمية البشرية",
    shortName: "UHD",
    lat: 35.5245,
    lng: 45.355,
  },
  {
    nameEn: "Cihan University – Sulaimaniya",
    nameCkb: "زانکۆی جیهان - سلێمانی",
    nameAr: "جامعة جيهان - السليمانية",
    shortName: "Cihan",
    lat: 35.586,
    lng: 45.423,
  },
];

const neighborhoods = [
  { nameEn: "Salim Street", nameCkb: "شەقامی سالم", nameAr: "شارع سالم", lat: 35.562, lng: 45.435 },
  { nameEn: "Raparin", nameCkb: "ڕاپەڕین", nameAr: "رابرين", lat: 35.553, lng: 45.409 },
  { nameEn: "Bakhtiari", nameCkb: "بەختیاری", nameAr: "بختياري", lat: 35.574, lng: 45.426 },
  { nameEn: "Azadi", nameCkb: "ئازادی", nameAr: "آزادي", lat: 35.565, lng: 45.438 },
  { nameEn: "Sarchinar", nameCkb: "سەرچنار", nameAr: "سەرچنار", lat: 35.535, lng: 45.365 },
  { nameEn: "Kani Askan", nameCkb: "کانی ئاسکان", nameAr: "كاني اسكان", lat: 35.582, lng: 45.414 },
  { nameEn: "Shorish", nameCkb: "شۆڕش", nameAr: "شۆڕش", lat: 35.56, lng: 45.43 },
  { nameEn: "Ibrahim Pasha", nameCkb: "ئیبراهیم پاشا", nameAr: "إبراهيم باشا", lat: 35.568, lng: 45.432 },
  { nameEn: "Tooi Malik", nameCkb: "تووی مەلیک", nameAr: "طوي ملك", lat: 35.55, lng: 45.42 },
  { nameEn: "Qularaisi", nameCkb: "قولاڕەسی", nameAr: "قولارەسي", lat: 35.548, lng: 45.398 },
  { nameEn: "Rizgari", nameCkb: "ڕزگاری", nameAr: "رزگاري", lat: 35.578, lng: 45.435 },
  { nameEn: "Zargata", nameCkb: "زەرگەتە", nameAr: "زەرگەتە", lat: 35.545, lng: 45.385 },
  { nameEn: "Goizha", nameCkb: "گۆیژە", nameAr: "گويژە", lat: 35.587, lng: 45.445 },
  { nameEn: "Hawari Shar", nameCkb: "هاواری شار", nameAr: "هاواري شار", lat: 35.571, lng: 45.407 },
  { nameEn: "Kurdsat", nameCkb: "کوردسات", nameAr: "كوردسات", lat: 35.56, lng: 45.402 },
  { nameEn: "German Village", nameCkb: "گەرمان ڤیلەج", nameAr: "القرية الألمانية", lat: 35.59, lng: 45.435 },
  { nameEn: "Sarwari", nameCkb: "سەروەری", nameAr: "سەروەري", lat: 35.533, lng: 45.398 },
];

type ListingSeed = {
  title: string;
  description: string;
  type: "apartment" | "private_room" | "shared_room";
  rentAmount: number;
  bedrooms: number;
  bathrooms: number;
  floor: number;
  furnished: "yes" | "no" | "partial";
  maxOccupants: number;
  genderPreference: "male" | "female" | "any";
  neighborhood: string;
  billsIncluded: string[];
  amenities: string[];
};

const listingSeeds: ListingSeed[] = [
  { title: "Sunny two-bedroom near AUIS", description: "Bright, furnished apartment with a separate kitchen and a small balcony. A short drive from the university.", type: "apartment", rentAmount: 650000, bedrooms: 2, bathrooms: 1, floor: 3, furnished: "yes", maxOccupants: 3, genderPreference: "any", neighborhood: "Goizha", billsIncluded: ["water"], amenities: ["AC", "heating", "washing_machine", "kitchen", "balcony"] },
  { title: "Private room on Salim Street", description: "Quiet private room in a shared student apartment. Generator and internet are available.", type: "private_room", rentAmount: 250000, bedrooms: 1, bathrooms: 1, floor: 2, furnished: "yes", maxOccupants: 1, genderPreference: "female", neighborhood: "Salim Street", billsIncluded: ["generator", "internet"], amenities: ["AC", "washing_machine", "internet", "security"] },
  { title: "Family apartment in Raparin", description: "Well-kept two-bedroom apartment with good natural light and easy access to shops.", type: "apartment", rentAmount: 500000, bedrooms: 2, bathrooms: 1, floor: 1, furnished: "partial", maxOccupants: 4, genderPreference: "any", neighborhood: "Raparin", billsIncluded: ["water"], amenities: ["heating", "kitchen", "parking"] },
  { title: "Shared room close to SPU", description: "One bed available in a clean shared apartment. Ideal for a student who prefers a calm home.", type: "shared_room", rentAmount: 180000, bedrooms: 1, bathrooms: 1, floor: 2, furnished: "yes", maxOccupants: 2, genderPreference: "male", neighborhood: "Hawari Shar", billsIncluded: ["internet"], amenities: ["AC", "kitchen", "internet"] },
  { title: "Modern studio in Bakhtiari", description: "Compact furnished studio with a private bathroom, kitchen corner, and elevator access.", type: "private_room", rentAmount: 350000, bedrooms: 1, bathrooms: 1, floor: 5, furnished: "yes", maxOccupants: 1, genderPreference: "any", neighborhood: "Bakhtiari", billsIncluded: ["water"], amenities: ["AC", "heating", "elevator", "security"] },
  { title: "Three-bedroom home near Azadi", description: "Spacious apartment with generator service and room for a small student group.", type: "apartment", rentAmount: 800000, bedrooms: 3, bathrooms: 2, floor: 4, furnished: "partial", maxOccupants: 5, genderPreference: "any", neighborhood: "Azadi", billsIncluded: ["generator"], amenities: ["AC", "heating", "kitchen", "parking", "balcony"] },
  { title: "Student room in Sarchinar", description: "Furnished room in a shared flat. Water and internet are included in the rent.", type: "private_room", rentAmount: 220000, bedrooms: 1, bathrooms: 1, floor: 1, furnished: "yes", maxOccupants: 1, genderPreference: "female", neighborhood: "Sarchinar", billsIncluded: ["water", "internet"], amenities: ["washing_machine", "kitchen", "internet"] },
  { title: "Quiet apartment near Kani Askan", description: "Two bedrooms, secure entry, and a practical layout close to local transport.", type: "apartment", rentAmount: 550000, bedrooms: 2, bathrooms: 1, floor: 2, furnished: "no", maxOccupants: 3, genderPreference: "any", neighborhood: "Kani Askan", billsIncluded: ["water"], amenities: ["heating", "kitchen", "security"] },
  { title: "Shared room for two students", description: "Affordable shared room with generator power and a furnished common area.", type: "shared_room", rentAmount: 150000, bedrooms: 1, bathrooms: 1, floor: 3, furnished: "yes", maxOccupants: 2, genderPreference: "male", neighborhood: "Shorish", billsIncluded: ["generator"], amenities: ["AC", "washing_machine", "kitchen"] },
  { title: "Bright apartment in Ibrahim Pasha", description: "Two-bedroom apartment with balcony and a washing machine. Available next month.", type: "apartment", rentAmount: 600000, bedrooms: 2, bathrooms: 2, floor: 3, furnished: "partial", maxOccupants: 4, genderPreference: "any", neighborhood: "Ibrahim Pasha", billsIncluded: ["water", "internet"], amenities: ["AC", "heating", "washing_machine", "balcony"] },
  { title: "Private room by Tooi Malik", description: "Simple, tidy room in a shared home. The owner lives nearby and keeps the building secure.", type: "private_room", rentAmount: 200000, bedrooms: 1, bathrooms: 1, floor: 1, furnished: "partial", maxOccupants: 1, genderPreference: "male", neighborhood: "Tooi Malik", billsIncluded: ["water"], amenities: ["kitchen", "security"] },
  { title: "Family-sized apartment in Qularaisi", description: "Three bedrooms, two bathrooms, and a large kitchen. Generator service is included.", type: "apartment", rentAmount: 900000, bedrooms: 3, bathrooms: 2, floor: 2, furnished: "no", maxOccupants: 6, genderPreference: "any", neighborhood: "Qularaisi", billsIncluded: ["generator", "water"], amenities: ["heating", "kitchen", "parking"] },
  { title: "Furnished room in Rizgari", description: "A clean private room for a student, with internet and water included.", type: "private_room", rentAmount: 275000, bedrooms: 1, bathrooms: 1, floor: 4, furnished: "yes", maxOccupants: 1, genderPreference: "female", neighborhood: "Rizgari", billsIncluded: ["water", "internet"], amenities: ["AC", "elevator", "internet"] },
  { title: "Goizha apartment with a view", description: "Comfortable two-bedroom home with a balcony and open views toward the hills.", type: "apartment", rentAmount: 700000, bedrooms: 2, bathrooms: 1, floor: 5, furnished: "yes", maxOccupants: 4, genderPreference: "any", neighborhood: "Goizha", billsIncluded: ["water"], amenities: ["AC", "heating", "elevator", "balcony", "security"] },
  { title: "Shared student flat in Kurdsat", description: "One room available in a relaxed shared apartment. Kitchen and laundry are ready to use.", type: "shared_room", rentAmount: 175000, bedrooms: 1, bathrooms: 1, floor: 2, furnished: "partial", maxOccupants: 2, genderPreference: "female", neighborhood: "Kurdsat", billsIncluded: ["internet"], amenities: ["washing_machine", "kitchen", "internet"] },
  { title: "Room near German Village", description: "Private furnished room in a quiet part of the city, with secure building access.", type: "private_room", rentAmount: 300000, bedrooms: 1, bathrooms: 1, floor: 1, furnished: "yes", maxOccupants: 1, genderPreference: "any", neighborhood: "German Village", billsIncluded: ["water"], amenities: ["AC", "heating", "security"] },
  { title: "Affordable flat in Sarwari", description: "Two-bedroom unfurnished apartment with a practical kitchen and nearby shops.", type: "apartment", rentAmount: 420000, bedrooms: 2, bathrooms: 1, floor: 2, furnished: "no", maxOccupants: 3, genderPreference: "any", neighborhood: "Sarwari", billsIncluded: [], amenities: ["heating", "kitchen", "parking"] },
  { title: "Azadi private room with internet", description: "Furnished room in a shared apartment. Internet and generator access are included.", type: "private_room", rentAmount: 280000, bedrooms: 1, bathrooms: 1, floor: 3, furnished: "yes", maxOccupants: 1, genderPreference: "male", neighborhood: "Azadi", billsIncluded: ["generator", "internet"], amenities: ["AC", "washing_machine", "internet"] },
  { title: "Two-bedroom in Hawari Shar", description: "Partly furnished home with two bedrooms, a balcony, and a bright sitting room.", type: "apartment", rentAmount: 575000, bedrooms: 2, bathrooms: 1, floor: 3, furnished: "partial", maxOccupants: 4, genderPreference: "any", neighborhood: "Hawari Shar", billsIncluded: ["water"], amenities: ["AC", "heating", "kitchen", "balcony"] },
  { title: "Shared room near the university area", description: "Two beds in a student home with internet access and a shared kitchen.", type: "shared_room", rentAmount: 160000, bedrooms: 1, bathrooms: 1, floor: 1, furnished: "yes", maxOccupants: 2, genderPreference: "female", neighborhood: "Raparin", billsIncluded: ["internet"], amenities: ["washing_machine", "kitchen", "internet"] },
  { title: "Top-floor apartment in Bakhtiari", description: "Three bedrooms and an elevator-served building. Generator service can be arranged.", type: "apartment", rentAmount: 850000, bedrooms: 3, bathrooms: 2, floor: 6, furnished: "yes", maxOccupants: 5, genderPreference: "any", neighborhood: "Bakhtiari", billsIncluded: ["water"], amenities: ["AC", "heating", "elevator", "balcony", "parking"] },
  { title: "Simple private room on Salim Street", description: "Affordable room in a shared flat close to groceries and public transport.", type: "private_room", rentAmount: 195000, bedrooms: 1, bathrooms: 1, floor: 2, furnished: "partial", maxOccupants: 1, genderPreference: "male", neighborhood: "Salim Street", billsIncluded: [], amenities: ["kitchen", "security"] },
  { title: "Furnished apartment in Shorish", description: "Two-bedroom apartment with a furnished living area and washing machine.", type: "apartment", rentAmount: 625000, bedrooms: 2, bathrooms: 1, floor: 4, furnished: "yes", maxOccupants: 4, genderPreference: "any", neighborhood: "Shorish", billsIncluded: ["generator"], amenities: ["AC", "heating", "washing_machine", "kitchen"] },
  { title: "Private room in a calm family home", description: "A private furnished room with internet and a shared kitchen. Student tenants welcome.", type: "private_room", rentAmount: 240000, bedrooms: 1, bathrooms: 1, floor: 1, furnished: "yes", maxOccupants: 1, genderPreference: "female", neighborhood: "Zargata", billsIncluded: ["internet"], amenities: ["heating", "kitchen", "internet", "security"] },
  { title: "Three-bedroom near the city center", description: "Spacious partly furnished apartment with parking and generator service.", type: "apartment", rentAmount: 875000, bedrooms: 3, bathrooms: 2, floor: 3, furnished: "partial", maxOccupants: 5, genderPreference: "any", neighborhood: "Ibrahim Pasha", billsIncluded: ["generator"], amenities: ["AC", "heating", "kitchen", "parking", "balcony"] },
];

const photoUrls = [
  "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1280&q=70",
  "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1280&q=70",
  "https://images.unsplash.com/photo-1484154218962-a197022b5858?auto=format&fit=crop&w=1280&q=70",
  "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1280&q=70",
];

async function seedDatabase() {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword || adminPassword.length < 8) {
    throw new Error("Set SEED_ADMIN_PASSWORD (at least 8 characters) before running the seed.");
  }

  const [existingUser] = await db.select({ id: usersTable.id }).from(usersTable).limit(1);
  if (existingUser) {
    logger.info("Sakan seed skipped: users already exist.");
    return;
  }

  const adminPasswordHash = await bcrypt.hash(adminPassword, 12);
  const samplePasswordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 10);

  await db.transaction(async (tx) => {
    await tx
      .insert(universitiesTable)
      .values(universities)
      .onConflictDoNothing({ target: universitiesTable.shortName });
    await tx
      .insert(neighborhoodsTable)
      .values(neighborhoods)
      .onConflictDoNothing({ target: neighborhoodsTable.nameEn });

    const seededUniversities = await tx.select().from(universitiesTable);
    const seededNeighborhoods = await tx.select().from(neighborhoodsTable);
    const universityIds = new Map(
      seededUniversities.map((university) => [university.shortName, university.id]),
    );
    const neighborhoodByName = new Map(
      seededNeighborhoods.map((neighborhood) => [neighborhood.nameEn, neighborhood]),
    );

    const [admin] = await tx
      .insert(usersTable)
      .values({
        role: "admin",
        fullName: "Sakan Demo Admin",
        email: "admin@sakan.app",
        phone: "+964 770 100 0000",
        passwordHash: adminPasswordHash,
        gender: "male",
        language: "en",
      })
      .returning({ id: usersTable.id });
    if (!admin) throw new Error("Could not create the seeded administrator.");

    const ownerIds: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const [owner] = await tx
        .insert(usersTable)
        .values({
          role: "owner",
          fullName: ["Dara Ahmed", "Shilan Karim", "Hemn Salih", "Nawzad Omar", "Rojin Mahmood"][index]!,
          email: `owner${index + 1}@demo.sakan.app`,
          phone: `+964 770 110 ${String(index + 1).padStart(4, "0")}`,
          passwordHash: samplePasswordHash,
          gender: index % 2 === 0 ? "male" : "female",
          language: "en",
        })
        .returning({ id: usersTable.id });
      if (owner) ownerIds.push(owner.id);
    }

    const studentIds: string[] = [];
    for (let index = 0; index < 15; index += 1) {
      const shortName = universities[index % universities.length]!.shortName;
      const [student] = await tx
        .insert(usersTable)
        .values({
          role: "student",
          fullName: [
            "Ava Rahim",
            "Haval Karim",
            "Narin Ahmed",
            "Soran Salih",
            "Dilan Omar",
            "Aram Mahmood",
            "Lana Hassan",
            "Ranj Majid",
            "Shadman Farhad",
            "Zhyar Aziz",
            "Yara Abdulrahman",
            "Kawa Qadir",
            "Sazan Mohammed",
            "Bawan Ismail",
            "Bersin Jamal",
          ][index]!,
          email: `student${String(index + 1).padStart(2, "0")}@demo.sakan.app`,
          phone: `+964 770 120 ${String(index + 1).padStart(4, "0")}`,
          passwordHash: samplePasswordHash,
          gender: index % 2 === 0 ? "female" : "male",
          universityId: universityIds.get(shortName)!,
          language: "en",
          bio: "University student in Sulaimani looking for a comfortable, respectful place to live.",
        })
        .returning({ id: usersTable.id });
      if (student) studentIds.push(student.id);
    }

    const listingIds: string[] = [];
    for (let index = 0; index < listingSeeds.length; index += 1) {
      const listing = listingSeeds[index]!;
      const neighborhood = neighborhoodByName.get(listing.neighborhood);
      if (!neighborhood) throw new Error(`Missing seed neighborhood: ${listing.neighborhood}`);
      const [createdListing] = await tx
        .insert(listingsTable)
        .values({
          ownerId: ownerIds[index % ownerIds.length]!,
          type: listing.type,
          title: listing.title,
          description: listing.description,
          rentAmount: listing.rentAmount,
          currency: "IQD",
          billsIncluded: listing.billsIncluded,
          deposit: listing.rentAmount,
          bedrooms: listing.bedrooms,
          bathrooms: listing.bathrooms,
          floor: listing.floor,
          furnished: listing.furnished,
          maxOccupants: listing.maxOccupants,
          genderPreference: listing.genderPreference,
          neighborhoodId: neighborhood.id,
          addressText: `${listing.neighborhood}, Sulaimani`,
          lat: neighborhood.lat + ((index % 3) - 1) * 0.0012,
          lng: neighborhood.lng + ((index % 4) - 1.5) * 0.0011,
          showExactLocation: false,
          amenities: listing.amenities,
          availableFrom: "2026-11-01",
          lastConfirmedAt: new Date(),
        })
        .returning({ id: listingsTable.id });
      if (!createdListing) continue;
      listingIds.push(createdListing.id);
      await tx.insert(listingPhotosTable).values({
        listingId: createdListing.id,
        url: photoUrls[index % photoUrls.length]!,
        sortOrder: 0,
      });
    }

    const roommateProfiles = studentIds.slice(0, 12).map((userId, index) => {
      const choices = [
        ["Raparin", "Salim Street"],
        ["Bakhtiari", "Azadi"],
        ["Goizha", "Kani Askan"],
        ["Shorish", "Kurdsat"],
        ["Sarchinar", "Rizgari"],
        ["Hawari Shar", "Salim Street"],
      ][index % 6]!;
      return {
        userId,
        isActive: true,
        situation: (index % 3 === 0 ? "have_place" : "need_place") as
          | "have_place"
          | "need_place",
        budgetMin: 150000 + (index % 4) * 50000,
        budgetMax: 350000 + (index % 5) * 50000,
        preferredNeighborhoodIds: choices
          .map((name) => neighborhoodByName.get(name)?.id)
          .filter((id): id is number => id !== undefined),
        moveInDate: "2026-11-01",
        roommatesWanted: 1 + (index % 2),
        sleepSchedule: (["early", "late", "flexible"] as const)[index % 3]!,
        cleanliness: 3 + (index % 3),
        smoking: (["no", "outside", "yes"] as const)[index % 3]!,
        guests: (["rarely", "sometimes", "often"] as const)[index % 3]!,
        studyNoise: (index % 2 === 0 ? "quiet" : "dont_mind") as
          | "quiet"
          | "dont_mind",
        cooking: (["often", "sometimes", "rarely"] as const)[index % 3]!,
        pets: (index % 3 === 0 ? "ok" : "no") as "ok" | "no",
        interests: [
          ["reading", "coffee", "walking"],
          ["football", "cooking", "music"],
          ["art", "study groups", "films"],
        ][index % 3]!,
        bio: "Student looking for a considerate roommate and a clean, comfortable home.",
        linkedListingId:
          index % 3 === 0 ? listingIds[index % listingIds.length] ?? null : null,
      };
    });
    await tx.insert(roommateProfilesTable).values(roommateProfiles);

    const conversations = [];
    for (let index = 0; index < 3; index += 1) {
      const [conversation] = await tx
        .insert(conversationsTable)
        .values({ listingId: listingIds[index] })
        .returning({ id: conversationsTable.id });
      if (!conversation) continue;
      conversations.push(conversation.id);
      await tx.insert(conversationParticipantsTable).values([
        { conversationId: conversation.id, userId: studentIds[index]! },
        { conversationId: conversation.id, userId: ownerIds[index]! },
      ]);
      await tx.insert(messagesTable).values({
        conversationId: conversation.id,
        senderId: studentIds[index]!,
        body: "Hello, is this place still available?",
        sharedListingId: listingIds[index]!,
      });
    }

    await tx
      .update(conversationsTable)
      .set({ lastMessageAt: new Date() })
      .where(inArray(conversationsTable.id, conversations));

    await tx.insert(reportsTable).values([
      {
        reporterId: studentIds[0]!,
        targetType: "listing",
        targetId: listingIds[2]!,
        reason: "wrong_price_info",
        details: "The listed monthly amount may need to be confirmed.",
        status: "open",
      },
      {
        reporterId: studentIds[1]!,
        targetType: "user",
        targetId: studentIds[8]!,
        reason: "other",
        details: "Please review this sample report.",
        status: "open",
      },
    ]);
  });

  logger.info(
    { admins: 1, owners: 5, students: 15, listings: listingSeeds.length, roommateProfiles: 12, conversations: 3, reports: 2 },
    "Sakan sample data seeded",
  );
}

seedDatabase()
  .catch((error: unknown) => {
    logger.error({ error }, "Sakan database seed failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
