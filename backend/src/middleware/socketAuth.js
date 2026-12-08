import { authenticateWithSupabaseToken } from "../lib/supabaseAuth.js";

function extractToken(socket) {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, "").trim();
  }

  const header = socket.handshake.headers?.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice(7).trim();
  }

  return null;
}

export async function socketAuth(socket, next) {
  try {
    const token = extractToken(socket);
    if (!token) {
      return next(new Error("Authentication error: Missing token"));
    }

    const { supabase, user, profile } =
      await authenticateWithSupabaseToken(token);

    socket.data.user = {
      id: user.id,
      email: user.email,
      role: profile.role,
      full_name: profile.full_name,
    };
    socket.data.supabase = supabase;
    return next();
  } catch (err) {
    return next(
      new Error(`Authentication error: ${err?.message || "Unauthorized"}`)
    );
  }
}
