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

export async function verifySupabaseToken(token) {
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

export function createUserSupabaseClient(accessToken) {
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY in backend env");
  }

  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}
