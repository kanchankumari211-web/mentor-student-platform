import { authenticateWithSupabaseToken } from "../lib/supabaseAuth.js";

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Missing authorization token." });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: "Missing authorization token." });
    }

    const { supabase, user, profile } =
      await authenticateWithSupabaseToken(token);

    req.user = user;
    req.profile = profile;
    req.supabase = supabase;
    return next();
  } catch (err) {
    const status = err?.status || 401;
    const prefix = status === 401 ? "Unauthorized: " : "";
    return res.status(status).json({
      error: `${prefix}${err?.message || "Invalid or expired token"}`,
    });
  }
}
