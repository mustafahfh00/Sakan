import { boolean, integer, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { genderEnum, languageEnum, userRoleEnum } from "./enums";
import { universitiesTable } from "./places";

export const usersTable = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  role: userRoleEnum("role").notNull(),
  fullName: varchar("full_name", { length: 120 }).notNull(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  phone: varchar("phone", { length: 20 }).notNull(),
  phoneVisible: boolean("phone_visible").notNull().default(false),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  gender: genderEnum("gender").notNull(),
  universityId: integer("university_id").references(() => universitiesTable.id, {
    onDelete: "set null",
  }),
  avatarUrl: varchar("avatar_url", { length: 2048 }),
  bio: varchar("bio", { length: 500 }),
  language: languageEnum("language").notNull().default("en"),
  expoPushToken: varchar("expo_push_token", { length: 512 }),
  isBanned: boolean("is_banned").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
