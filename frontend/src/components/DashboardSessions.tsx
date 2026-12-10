"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSession, fetchSessions } from "@/lib/api/sessions";
import type { UserRole } from "@/types/auth";
import type { Session } from "@/types/session";
import StatusBadge from "./StatusBadge";

interface DashboardSessionsProps {
  role: UserRole;
}

export default function DashboardSessions({ role }: DashboardSessionsProps) {
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [title, setTitle] = useState("");
  const [joinInput, setJoinInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const list = await fetchSessions();
      setSessions(list);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Cannot reach the server. Please try again in a moment."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  async function handleCreateSession(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setCreating(true);
    try {
      const created = await createSession(title.trim() || undefined);
      setTitle("");
      setLoadError(null);
      setSessions((prev) => [created, ...prev]);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Cannot reach the server. Please try again in a moment."
      );
    } finally {
      setCreating(false);
    }
  }

  function handleJoinSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = joinInput.trim();
    if (!trimmed) return;

    const match = trimmed.match(/\/session\/([^/?#]+)/);
    const sessionId = match ? match[1] : trimmed;
    router.push(`/session/${sessionId}`);
  }

  async function handleCopyLink(sessionId: string) {
    const link = `${window.location.origin}/session/${sessionId}`;
    await navigator.clipboard.writeText(link);
    setCopiedId(sessionId);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="mt-8 space-y-6">
      {role === "mentor" ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <h2 className="text-lg font-semibold">Create a New Session</h2>
          <p className="mt-1 text-sm text-slate-400">
            Generate a private 1-on-1 session link to share with a student.
          </p>
          <form
            onSubmit={handleCreateSession}
            className="mt-4 flex flex-col gap-3 sm:flex-row"
          >
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Session title (optional, e.g. React Hooks Review)"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {creating ? "Creating..." : "Create Session"}
            </button>
          </form>
        </section>
      ) : (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <h2 className="text-lg font-semibold">Join a Session</h2>
          <p className="mt-1 text-sm text-slate-400">
            Paste the session invite link or session ID shared by your mentor.
          </p>
          <form
            onSubmit={handleJoinSubmit}
            className="mt-4 flex flex-col gap-3 sm:flex-row"
          >
            <input
              type="text"
              required
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value)}
              placeholder="Paste /session/... link or session ID"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Join Session
            </button>
          </form>
        </section>
      )}

      {actionError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-medium text-red-200 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Your Sessions</h2>
          <button
            type="button"
            onClick={loadSessions}
            disabled={loading}
            className="text-xs font-medium text-slate-400 hover:text-slate-200 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {loading ? (
          <div className="mt-5 flex items-center gap-3 text-sm text-slate-400">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
            Loading sessions...
          </div>
        ) : loadError ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={loadSessions}
              className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-500"
            >
              Retry
            </button>
          </div>
        ) : sessions.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-800 bg-slate-950/40 p-6 text-center">
            <p className="text-sm text-slate-400">
              {role === "mentor"
                ? "No sessions yet. Create your first session above to get an invite link."
                : "You haven't joined any sessions yet. Paste an invite link above to get started."}
            </p>
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {sessions.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/70 p-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <span className="font-medium text-slate-100">
                      {session.title}
                    </span>
                    <StatusBadge status={session.status} />
                  </div>
                  <p className="text-xs text-slate-400">
                    {role === "mentor"
                      ? `Student: ${session.student?.full_name || "Waiting for student"}`
                      : `Mentor: ${session.mentor?.full_name || "Mentor"}`}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {role === "mentor" && session.status !== "ended" && (
                    <button
                      type="button"
                      onClick={() => handleCopyLink(session.id)}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      {copiedId === session.id ? "Copied!" : "Copy Link"}
                    </button>
                  )}
                  <Link
                    href={`/session/${session.id}`}
                    className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
                  >
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
