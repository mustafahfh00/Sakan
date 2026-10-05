import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { sendApiError } from "./lib/api-error";

const app: Express = express();

app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);
app.use((
  err: unknown,
  req: express.Request,
  res: express.Response,
  _next: express.NextFunction,
) => {
  req.log.error({ err }, "Unhandled API error");
  sendApiError(res, 500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
});

export default app;
