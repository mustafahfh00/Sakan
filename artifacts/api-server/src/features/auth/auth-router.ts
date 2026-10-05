import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { rateLimit } from "express-rate-limit";
import { Router, type IRouter } from "express";
import { asc, eq } from "drizzle-orm";
import {
  loginSchema,
  profileUpdateSchema,
  registerSchema,
} from "@workspace/api-zod";
import { db } from "@workspace/db";
import {
  universitiesTable,
  usersTable,
} from "@workspace/db/schema";
import { sendApiError } from "../../lib/api-error";
import { getJwtSecret, requireAuth } from "./auth-middleware";

const router: IRouter = Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) => {
    sendApiError(res, 429, "RATE_LIMITED", "Too many sign-in attempts. Try again in 15 minutes.");
  },
});

async function loadProfile(userId: string) {
  const [profile] = await db
    .select({
      id: usersTable.id,
      role: usersTable.role,
      fullName: usersTable.fullName,
      email: usersTable.email,
      phone: usersTable.phone,
      phoneVisible: usersTable.phoneVisible,
      gender: usersTable.gender,
      universityId: usersTable.universityId,
      universityName: universitiesTable.nameEn,
      avatarUrl: usersTable.avatarUrl,
      bio: usersTable.bio,
      language: usersTable.language,
      isBanned: usersTable.isBanned,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .leftJoin(universitiesTable, eq(usersTable.universityId, universitiesTable.id))
    .where(eq(usersTable.id, userId))
    .limit(1);
  return profile ?? null;
}

function createAccessToken(user: { id: string; role: string }) {
  return jwt.sign({ role: user.role }, getJwtSecret(), {
    subject: user.id,
    expiresIn: "7d",
  });
}

router.post("/auth/register", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    sendApiError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Check your details.");
    return;
  }

  const input = parsed.data;
  const [existingUser] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.email, input.email))
    .limit(1);
  if (existingUser) {
    sendApiError(res, 409, "EMAIL_IN_USE", "An account with this email already exists.");
    return;
  }

  let universityId: number | null = null;
  if (input.role === "student") {
    universityId = input.universityId ?? null;
    if (!universityId) {
      sendApiError(res, 400, "UNIVERSITY_REQUIRED", "Choose your university.");
      return;
    }
    const [university] = await db
      .select({ id: universitiesTable.id })
      .from(universitiesTable)
      .where(eq(universitiesTable.id, universityId))
      .limit(1);
    if (!university) {
      sendApiError(res, 400, "INVALID_UNIVERSITY", "Choose a listed university.");
      return;
    }
  }

  const passwordHash = await bcrypt.hash(input.password, 12);
  const [createdUser] = await db
    .insert(usersTable)
    .values({
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      passwordHash,
      role: input.role,
      gender: input.gender,
      universityId,
      phoneVisible: false,
      language: "en",
    })
    .returning({ id: usersTable.id, role: usersTable.role });

  if (!createdUser) {
    sendApiError(res, 500, "ACCOUNT_CREATE_FAILED", "Your account could not be created. Try again.");
    return;
  }

  const user = await loadProfile(createdUser.id);
  if (!user) {
    sendApiError(res, 500, "PROFILE_LOAD_FAILED", "Your account was created, but the profile could not be loaded.");
    return;
  }

  req.log.info({ userId: createdUser.id, role: createdUser.role }, "Account registered");
  res.status(201).json({
    accessToken: createAccessToken(createdUser),
    user,
  });
});

router.post("/auth/login", loginLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    sendApiError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Enter your email and password.");
    return;
  }

  const [userRow] = await db
    .select({
      id: usersTable.id,
      role: usersTable.role,
      passwordHash: usersTable.passwordHash,
      isBanned: usersTable.isBanned,
    })
    .from(usersTable)
    .where(eq(usersTable.email, parsed.data.email))
    .limit(1);

  if (!userRow || !(await bcrypt.compare(parsed.data.password, userRow.passwordHash))) {
    sendApiError(res, 401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    return;
  }
  if (userRow.isBanned) {
    sendApiError(res, 403, "ACCOUNT_BANNED", "This account has been restricted.");
    return;
  }

  const user = await loadProfile(userRow.id);
  if (!user) {
    sendApiError(res, 404, "PROFILE_NOT_FOUND", "This account could not be found.");
    return;
  }

  req.log.info({ userId: userRow.id }, "Account signed in");
  res.json({
    accessToken: createAccessToken(userRow),
    user,
  });
});

router.get("/me", requireAuth, async (_req, res) => {
  const user = await loadProfile(res.locals.userId as string);
  if (!user) {
    sendApiError(res, 404, "PROFILE_NOT_FOUND", "This account could not be found.");
    return;
  }
  if (user.isBanned) {
    sendApiError(res, 403, "ACCOUNT_BANNED", "This account has been restricted.");
    return;
  }
  res.json(user);
});

router.patch("/me", requireAuth, async (req, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    sendApiError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Check your profile details.");
    return;
  }

  const userId = res.locals.userId as string;
  const [currentUser] = await db
    .select({
      id: usersTable.id,
      role: usersTable.role,
      universityId: usersTable.universityId,
    })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (!currentUser) {
    sendApiError(res, 404, "PROFILE_NOT_FOUND", "This account could not be found.");
    return;
  }

  const updates = parsed.data;
  const nextUniversityId =
    updates.universityId === undefined
      ? currentUser.universityId
      : updates.universityId;
  if (currentUser.role === "student" && nextUniversityId === null) {
    sendApiError(res, 400, "UNIVERSITY_REQUIRED", "Students must choose a university.");
    return;
  }
  if (nextUniversityId !== null && nextUniversityId !== undefined) {
    const [university] = await db
      .select({ id: universitiesTable.id })
      .from(universitiesTable)
      .where(eq(universitiesTable.id, nextUniversityId))
      .limit(1);
    if (!university) {
      sendApiError(res, 400, "INVALID_UNIVERSITY", "Choose a listed university.");
      return;
    }
  }

  await db
    .update(usersTable)
    .set({ ...updates, updatedAt: new Date() })
    .where(eq(usersTable.id, userId));

  const user = await loadProfile(userId);
  if (!user) {
    sendApiError(res, 404, "PROFILE_NOT_FOUND", "This account could not be found.");
    return;
  }
  req.log.info({ userId }, "Profile updated");
  res.json(user);
});

router.get("/universities", async (_req, res) => {
  const universities = await db
    .select({
      id: universitiesTable.id,
      nameEn: universitiesTable.nameEn,
      nameCkb: universitiesTable.nameCkb,
      nameAr: universitiesTable.nameAr,
      shortName: universitiesTable.shortName,
      lat: universitiesTable.lat,
      lng: universitiesTable.lng,
    })
    .from(universitiesTable)
    .orderBy(asc(universitiesTable.nameEn));
  res.json(universities);
});

export default router;
