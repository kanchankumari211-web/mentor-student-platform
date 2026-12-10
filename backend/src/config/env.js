import dotenv from "dotenv";

dotenv.config();

const frontendUrl = (process.env.FRONTEND_URL || "")
  .trim()
  .replace(/\/+$/, "");

if (!frontendUrl) {
  throw new Error(
    "Missing FRONTEND_URL environment variable. Set it to your frontend origin (e.g. http://localhost:3000 or https://your-app.vercel.app)."
  );
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  frontendUrl,
  supabaseUrl: (process.env.SUPABASE_URL || "").trim(),
  supabaseAnonKey: (process.env.SUPABASE_ANON_KEY || "").trim(),
  sessionMaxDurationMinutes:
    Number(process.env.SESSION_MAX_DURATION_MINUTES) || 120,
  sessionIdleTimeoutMinutes:
    Number(process.env.SESSION_IDLE_TIMEOUT_MINUTES) || 10,
};
