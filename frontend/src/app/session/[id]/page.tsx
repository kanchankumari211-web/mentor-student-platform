import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import LogoutButton from "@/components/LogoutButton";
import SessionRoom from "@/components/SessionRoom";
import type { Profile, UserRole } from "@/types/auth";

interface SessionPageProps {
  params: Promise<{ id: string }>;
}

export default async function SessionPage({ params }: SessionPageProps) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/session/${id}`);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, created_at")
    .eq("id", user.id)
    .single<Profile>();

  const role: UserRole =
    profile?.role ??
    (user.user_metadata?.role === "mentor" ? "mentor" : "student");

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-6 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <h1 className="text-2xl font-bold">Session Room</h1>
          <p className="mt-1 text-sm text-slate-400">
            Signed in as {profile?.full_name || user.email} ({role})
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="rounded-lg border border-slate-700 px-3.5 py-2 text-sm text-slate-200 hover:bg-slate-800"
          >
            Dashboard
          </Link>
          <LogoutButton />
        </div>
      </header>

      <SessionRoom sessionId={id} userId={user.id} userRole={role} />
    </main>
  );
}
