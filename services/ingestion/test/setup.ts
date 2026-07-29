import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Real project credentials live in supabase/.env (gitignored).
config({ path: path.resolve(__dirname, "..", "..", "..", "supabase", ".env") });
