import { createUserSupabaseClient } from "../lib/supabaseAuth.js";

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

    const supabase = createUserSupabaseClient(token);
    const { data, error: authError } = await supabase.auth.getUser(token);

    if (authError || !data?.user) {
      return res.status(401).json({
        error: `Unauthorized: ${authError?.message || "Invalid or expired token"}`,
      });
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
      console.error("Profile lookup error:", profileError);
      return res.status(500).json({
        error: `Failed to fetch user profile: ${profileError.message}`,
      });
    }

    if (!profile) {
      return res.status(403).json({
        error:
          "User profile not found in public.profiles. Ensure the schema SQL was applied before signup or backfill the user row.",
      });
    }

    req.user = user;
    req.profile = profile;
    req.supabase = supabase;
    return next();
  } catch (err) {
    return res.status(401).json({
      error: `Unauthorized: ${err?.message || "Invalid or expired token"}`,
    });
  }
}
