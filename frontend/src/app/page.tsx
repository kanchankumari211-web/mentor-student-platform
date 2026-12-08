import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 text-center">
      <span className="mb-3 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
        MVP • 1-on-1 Mentorship
      </span>
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
        1-on-1 Mentor–Student Platform
      </h1>
      <p className="mt-4 max-w-xl text-slate-400">
        Private 1-on-1 coding sessions with real-time shared editor, chat, and
        WebRTC video calling.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
        {user ? (
          <Link
            href="/dashboard"
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
          >
            Go to Dashboard
          </Link>
        ) : (
          <>
            <Link
              href="/signup"
              className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Get Started
            </Link>
            <Link
              href="/login"
              className="rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800"
            >
              Log In
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
