import { sql } from "drizzle-orm";
import {
  check,
  boolean,
  date,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import {
  cookingFrequencyEnum,
  guestFrequencyEnum,
  petsEnum,
  roommateSituationEnum,
  sleepScheduleEnum,
  smokingEnum,
  studyNoiseEnum,
} from "./enums";
import { listingsTable } from "./listings";
import { usersTable } from "./users";

export const roommateProfilesTable = pgTable(
  "roommate_profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    isActive: boolean("is_active")
      .notNull()
      .default(true),
    situation: roommateSituationEnum("situation").notNull(),
    budgetMin: integer("budget_min").notNull(),
    budgetMax: integer("budget_max").notNull(),
    preferredNeighborhoodIds: integer("preferred_neighborhood_ids")
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    moveInDate: date("move_in_date", {
      mode: "string",
    }).notNull(),
    roommatesWanted: integer("roommates_wanted").notNull().default(1),
    sleepSchedule: sleepScheduleEnum("sleep_schedule").notNull(),
    cleanliness: integer("cleanliness").notNull(),
    smoking: smokingEnum("smoking").notNull(),
    guests: guestFrequencyEnum("guests").notNull(),
    studyNoise: studyNoiseEnum("study_noise").notNull(),
    cooking: cookingFrequencyEnum("cooking").notNull(),
    pets: petsEnum("pets").notNull(),
    interests: text("interests").array().notNull().default(sql`'{}'::text[]`),
    bio: text("bio").notNull(),
    linkedListingId: uuid("linked_listing_id").references(() => listingsTable.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "roommate_profiles_cleanliness_range_check",
      sql`${table.cleanliness} BETWEEN 1 AND 5`,
    ),
    check(
      "roommate_profiles_budget_check",
      sql`${table.budgetMin} >= 0 AND ${table.budgetMax} >= ${table.budgetMin}`,
    ),
  ],
);
