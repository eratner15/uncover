// One crawl checks each route in dark and light at 390 x 844.
import { auditRoutes } from "./state-audit.mjs";
await auditRoutes("all");
await import("./return-check.mjs");
