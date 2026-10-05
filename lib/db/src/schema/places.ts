import { numeric, pgTable, serial, text } from "drizzle-orm/pg-core";

export const universitiesTable = pgTable("universities", {
  id: serial("id").primaryKey(),
  nameEn: text("name_en").notNull(),
  nameCkb: text("name_ckb").notNull(),
  nameAr: text("name_ar").notNull(),
  shortName: text("short_name").notNull().unique(),
  lat: numeric("lat", { precision: 10, scale: 7, mode: "number" }).notNull(),
  lng: numeric("lng", { precision: 10, scale: 7, mode: "number" }).notNull(),
});

export const neighborhoodsTable = pgTable("neighborhoods", {
  id: serial("id").primaryKey(),
  nameEn: text("name_en").notNull().unique(),
  nameCkb: text("name_ckb").notNull(),
  nameAr: text("name_ar").notNull(),
  lat: numeric("lat", { precision: 10, scale: 7, mode: "number" }).notNull(),
  lng: numeric("lng", { precision: 10, scale: 7, mode: "number" }).notNull(),
});
