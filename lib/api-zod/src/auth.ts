import { z } from "zod/v4";

export const iraqiPhoneSchema = z
  .string()
  .trim()
  .regex(/^\+964\s?7[0-9]{2}\s?[0-9]{3}\s?[0-9]{4}$/, {
    message: "Use the format +964 7XX XXX XXXX.",
  });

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

export const loginSchema = z
  .object({
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(1).max(72),
  })
  .strict();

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
