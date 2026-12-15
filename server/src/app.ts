import cors from "cors";
import express from "express";
import { rejectSensitiveKeysMiddleware } from "./middleware/security-guard.js";
import { activityRouter } from "./routes/activity.js";
import { agentRouter } from "./routes/agent.js";
import { attacksRouter } from "./routes/attacks.js";
import { healthRouter } from "./routes/health.js";
import { overviewRouter } from "./routes/overview.js";
import { reportRouter } from "./routes/report.js";

export function createRookApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: "256kb" }));
  app.use("/api", rejectSensitiveKeysMiddleware);

  app.use("/api", healthRouter);
  app.use("/api", overviewRouter);
  app.use("/api", agentRouter);
  app.use("/api", attacksRouter);
  app.use("/api", activityRouter);
  app.use("/api", reportRouter);

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err?.message ?? "Internal ROOK server error";
    const isRpcOrCustodyOutage =
      err?.name === "RuntimeCustodyError" ||
      /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|network|rpc/i.test(message);
    res.status(isRpcOrCustodyOutage ? 503 : 500).json({
      error: message,
      verificationStage: "LOCAL_VALIDATION_REJECTION",
      serviceDegraded: isRpcOrCustodyOutage,
    });
  });

  return app;
}
