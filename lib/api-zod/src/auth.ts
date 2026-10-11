/**
 * Form rules for the account screens (Zod = a library that checks data).
 * The register/login screens check the form with these BEFORE sending it, so the user sees
 * mistakes immediately. The server checks the same rules again (api-server/app/schemas.py),
 * because you can never trust only the app.
 */
import { z } from "zod/v4";

// Iraqi mobile number: +964 then 7XX XXX XXXX (spaces optional).
export const iraqiPhoneSchema = z
  .string()
  .trim()
  .regex(/^\+964\s?7[0-9]{2}\s?[0-9]{3}\s?[0-9]{4}$/, {
    message: "Use the format +964 7XX XXX XXXX.",
  });

// Register form: name 2-120 chars, valid email, Iraqi phone, password 8-72 chars,
// and students must choose a university (the superRefine part).
export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().toLowerCase(),
    phone: iraqiPhoneSchema,
    password: z.string().min(8).max(72),
    role: z.enum(["student", "owner"]),
    gender: z.enum(["male", "female"]),
    universityId: z.number().int().positive().nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.role === "student" && !value.universityId) {
      context.addIssue({
        code: "custom",
        path: ["universityId"],
        message: "Choose your university.",
      });
    }
  });

// Login form: email + password.
export const loginSchema = z
  .object({
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(1).max(72),
  })
  .strict();

// Profile edit form: every field optional, but at least one must be given.
export const profileUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: iraqiPhoneSchema.optional(),
    universityId: z.number().int().positive().nullable().optional(),
    phoneVisible: z.boolean().optional(),
    bio: z.string().trim().max(500).nullable().optional(),
    language: z.enum(["en", "ckb", "ar"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one profile field to update.",
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
