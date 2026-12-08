import { createClient } from "@supabase/supabase-js";
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from "jose";
import { env } from "../config/env.js";

const jwks = env.supabaseUrl
  ? createRemoteJWKSet(
      new URL(`${env.supabaseUrl}/auth/v1/.well-known/jwks.json`)
    )
  : null;

const supabase =
  env.supabaseUrl && env.supabaseAnonKey
    ? createClient(env.supabaseUrl, env.supabaseAnonKey)
    : null;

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

async function verifySupabaseToken(token) {
  const { alg } = decodeProtectedHeader(token);

  if (alg === "HS256" && env.supabaseJwtSecret) {
    const secret = new TextEncoder().encode(env.supabaseJwtSecret);
    const { payload } = await jwtVerify(token, secret, {
      audience: "authenticated",
    });
    return {
      id: payload.sub,
      email: payload.email ?? null,
      role: payload.user_metadata?.role ?? null,
    };
  }

  if (alg !== "HS256" && jwks) {
    const { payload } = await jwtVerify(token, jwks, {
      audience: "authenticated",
    });
    return {
      id: payload.sub,
      email: payload.email ?? null,
      role: payload.user_metadata?.role ?? null,
    };
  }

  if (supabase) {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      throw new Error(error?.message || "Invalid Supabase token");
    }
    return {
      id: data.user.id,
      email: data.user.email ?? null,
      role: data.user.user_metadata?.role ?? null,
    };
  }

  throw new Error(
    "Missing Supabase verification config (SUPABASE_JWT_SECRET or SUPABASE_URL + SUPABASE_ANON_KEY)"
  );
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
