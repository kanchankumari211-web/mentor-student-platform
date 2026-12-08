import { createClient } from "@supabase/supabase-js";
import { env } from "../config/env.js";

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

export async function authenticateWithSupabaseToken(token) {
  const supabase = createUserSupabaseClient(token);
  const { data, error: authError } = await supabase.auth.getUser(token);

  if (authError || !data?.user) {
    const err = new Error(authError?.message || "Invalid or expired token");
    err.status = 401;
    throw err;
  }

  const user = {
    id: data.user.id,
    email: data.user.email ?? null,
    role: data.user.user_metadata?.role ?? null,
  };

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, email, full_name, role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    const err = new Error(
      `Failed to fetch user profile: ${profileError.message}`
    );
    err.status = 500;
    throw err;
  }

  if (!profile) {
    const err = new Error(
      "User profile not found in public.profiles. Ensure the schema SQL was applied before signup or backfill the user row."
    );
    err.status = 403;
    throw err;
  }

  return { supabase, user, profile };
}
