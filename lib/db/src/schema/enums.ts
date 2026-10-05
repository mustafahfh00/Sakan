import { pgEnum } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["student", "owner", "admin"]);
export const genderEnum = pgEnum("gender", ["male", "female"]);
export const languageEnum = pgEnum("language", ["en", "ckb", "ar"]);

export const listingTypeEnum = pgEnum("listing_type", [
  "apartment",
  "private_room",
  "shared_room",
]);
export const currencyEnum = pgEnum("currency", ["IQD", "USD"]);
export const furnishedEnum = pgEnum("furnished", ["yes", "no", "partial"]);
export const genderPreferenceEnum = pgEnum("gender_preference", [
  "male",
  "female",
  "any",
]);
export const listingStatusEnum = pgEnum("listing_status", [
  "active",
  "rented",
  "hidden",
  "removed",
]);

export const roommateSituationEnum = pgEnum("roommate_situation", [
  "have_place",
  "need_place",
]);
export const sleepScheduleEnum = pgEnum("sleep_schedule", [
  "early",
  "late",
  "flexible",
]);
export const smokingEnum = pgEnum("smoking", ["no", "outside", "yes"]);
export const guestFrequencyEnum = pgEnum("guest_frequency", [
  "rarely",
  "sometimes",
  "often",
]);
export const studyNoiseEnum = pgEnum("study_noise", ["quiet", "dont_mind"]);
export const cookingFrequencyEnum = pgEnum("cooking_frequency", [
  "often",
  "sometimes",
  "rarely",
]);
export const petsEnum = pgEnum("pets", ["no", "ok"]);

export const reportTargetTypeEnum = pgEnum("report_target_type", [
  "listing",
  "user",
  "message",
]);
export const reportReasonEnum = pgEnum("report_reason", [
  "fake_scam",
  "already_rented",
  "wrong_price_info",
  "inappropriate_content",
  "harassment",
  "other",
]);
export const reportStatusEnum = pgEnum("report_status", [
  "open",
  "resolved",
  "dismissed",
]);
