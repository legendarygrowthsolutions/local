/**
 * Load .env / .env.local the way `next dev` and `next start` do, so the command-line scripts reach the same database
 * as the app (DATABASE_URL, and DATABASE_URL_UNPOOLED on Neon). Import it first. Variables already set in the shell win.
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
