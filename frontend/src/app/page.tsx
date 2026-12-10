import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="text-4xl font-bold tracking-tight text-slate-100 sm:text-5xl">
        1-on-1 Mentor–Student Platform
      </h1>
      <p className="mt-4 max-w-xl text-base text-slate-400">
        Private 1-on-1 coding mentorship rooms with a real-time shared code
        editor, live chat, and peer-to-peer video calling.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
        {user ? (
          <Link
            href="/dashboard"
            className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
          >
            Go to Dashboard
          </Link>
        ) : (
          <>
            <Link
              href="/login"
              className="rounded-lg border border-slate-700 bg-slate-900 px-6 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Sign up
            </Link>
          </>
        )}
      </div>

      <div className="mt-14 grid w-full max-w-3xl gap-4 text-left sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-sm font-semibold text-slate-100">
            Shared Code Editor
          </h2>
          <p className="mt-1.5 text-xs text-slate-400">
            Collaborate live in Monaco Editor with multi-language syntax
            highlighting.
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-sm font-semibold text-slate-100">
            1-on-1 Video Call
          </h2>
          <p className="mt-1.5 text-xs text-slate-400">
            Peer-to-peer WebRTC audio and video with mic and camera toggles.
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-sm font-semibold text-slate-100">
            Session Chat
          </h2>
          <p className="mt-1.5 text-xs text-slate-400">
            Persistent session messaging with join/leave notifications.
          </p>
        </div>
      </div>
    </main>
  );
}
