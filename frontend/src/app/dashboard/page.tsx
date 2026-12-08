import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import LogoutButton from "@/components/LogoutButton";
import type { Profile } from "@/types/auth";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, created_at")
    .eq("id", user.id)
    .single<Profile>();

  const role = profile?.role ?? (user.user_metadata?.role as string) ?? "student";
  const displayName =
    profile?.full_name || (user.user_metadata?.full_name as string) || user.email;

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">Dashboard</h1>
            <span className="rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium capitalize text-indigo-300">
              {role}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Signed in as {displayName} ({user.email})
          </p>
        </div>
        <LogoutButton />
      </header>

      <section className="mt-8 rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-lg font-semibold">
          {role === "mentor" ? "Mentor Workspace" : "Student Workspace"}
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          {role === "mentor"
            ? "Session creation and management will be added in the next step (Day 3–5)."
            : "Joining a session via invite link will be added in the next step (Day 3–5)."}
        </p>
      </section>
    </main>
  );
}
