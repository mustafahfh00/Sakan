import jwt, { type JwtPayload } from "jsonwebtoken";
import type { RequestHandler } from "express";
import { sendApiError } from "../../lib/api-error";

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET ?? process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("Set JWT_SECRET or SESSION_SECRET before starting the API.");
  }
  return secret;
}

export const requireAuth: RequestHandler = (req, res, next) => {
  const authorization = req.header("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!token) {
    sendApiError(res, 401, "AUTH_REQUIRED", "Sign in to continue.");
    return;
  }

  try {
    const payload = jwt.verify(token, getJwtSecret()) as JwtPayload;
    if (typeof payload.sub !== "string") {
      sendApiError(res, 401, "INVALID_TOKEN", "Your session has expired.");
      return;
    }
    res.locals.userId = payload.sub;
    next();
  } catch {
    sendApiError(res, 401, "INVALID_TOKEN", "Your session has expired.");
  }
};
