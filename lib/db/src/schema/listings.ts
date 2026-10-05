import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uuid,
  varchar,
  numeric,
} from "drizzle-orm/pg-core";
import {
  currencyEnum,
  furnishedEnum,
  genderPreferenceEnum,
  listingStatusEnum,
  listingTypeEnum,
} from "./enums";
import { neighborhoodsTable } from "./places";
import { usersTable } from "./users";

export const listingsTable = pgTable(
  "listings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    type: listingTypeEnum("type").notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    description: text("description").notNull(),
    rentAmount: integer("rent_amount").notNull(),
    currency: currencyEnum("currency").notNull().default("IQD"),
    billsIncluded: text("bills_included").array().notNull().default(sql`'{}'::text[]`),
    deposit: integer("deposit"),
    bedrooms: integer("bedrooms").notNull(),
    bathrooms: integer("bathrooms").notNull(),
    floor: integer("floor"),
    furnished: furnishedEnum("furnished").notNull(),
    maxOccupants: integer("max_occupants").notNull(),
    genderPreference: genderPreferenceEnum("gender_preference")
      .notNull()
      .default("any"),
    neighborhoodId: integer("neighborhood_id")
      .notNull()
      .references(() => neighborhoodsTable.id),
    addressText: text("address_text").notNull(),
    lat: numeric("lat", {
      precision: 10,
      scale: 7,
      mode: "number",
    }),
    lng: numeric("lng", {
      precision: 10,
      scale: 7,
      mode: "number",
    }),
    showExactLocation: boolean("show_exact_location")
      .notNull()
      .default(false),
    amenities: text("amenities").array().notNull().default(sql`'{}'::text[]`),
    availableFrom: date("available_from", { mode: "string" }).notNull(),
    status: listingStatusEnum("status").notNull().default("active"),
    lastConfirmedAt: timestamp("last_confirmed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    viewCount: integer("view_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("listings_status_rent_amount_idx").on(table.status, table.rentAmount),
    index("listings_neighborhood_id_idx").on(table.neighborhoodId),
    index("listings_lat_lng_idx").on(table.lat, table.lng),
  ],
);

export const listingPhotosTable = pgTable("listing_photos", {
  id: serial("id").primaryKey(),
  listingId: uuid("listing_id")
    .notNull()
    .references(() => listingsTable.id, { onDelete: "cascade" }),
  url: varchar("url", { length: 2048 }).notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const favoritesTable = pgTable(
  "favorites",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listingsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.userId, table.listingId],
    }),
  ],
);
