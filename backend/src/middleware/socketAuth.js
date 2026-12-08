import { verifySupabaseToken } from "../lib/supabaseAuth.js";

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

    const user = await verifySupabaseToken(token);
    if (!user?.id) {
      return next(new Error("Authentication error: Invalid token payload"));
    }

    socket.data.user = user;
    return next();
  } catch (err) {
    return next(
      new Error(`Authentication error: ${err?.message || "Unauthorized"}`)
    );
  }
}
