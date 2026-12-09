import dotenv from "dotenv";

dotenv.config();

export const env = {
  port: Number(process.env.PORT) || 5000,
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
  supabaseUrl: process.env.SUPABASE_URL || "",
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
  supabaseJwtSecret: process.env.SUPABASE_JWT_SECRET || "",
  sessionMaxDurationMinutes:
    Number(process.env.SESSION_MAX_DURATION_MINUTES) || 120,
  sessionIdleTimeoutMinutes:
    Number(process.env.SESSION_IDLE_TIMEOUT_MINUTES) || 10,
};
