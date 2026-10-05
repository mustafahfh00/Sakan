import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "../features/auth/auth-router";
import { sendApiError } from "../lib/api-error";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use((_req, res) => {
  sendApiError(res, 404, "NOT_FOUND", "This API route does not exist.");
});

export default router;
