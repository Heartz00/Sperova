import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Real project credentials live in supabase/.env (gitignored), one level up.
config({ path: path.resolve(__dirname, "..", ".env") });
