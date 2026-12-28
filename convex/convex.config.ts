import migrations from "@convex-dev/migrations/convex.config.js";
import { defineApp } from "convex/server";

const app = defineApp();
// The backfills each deploy runs (convex/migrations.ts).
app.use(migrations);

export default app;
