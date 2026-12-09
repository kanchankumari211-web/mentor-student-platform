"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSessionSocket } from "@/hooks/useSessionSocket";
import {
  ApiError,
  endSession,
  fetchSessionById,
  joinSession,
} from "@/lib/api/sessions";
import type { UserRole } from "@/types/auth";
import type { Session } from "@/types/session";
import ChatPanel from "./ChatPanel";
import CollaborativeEditor from "./CollaborativeEditor";
import StatusBadge from "./StatusBadge";
import VideoCallPanel from "./VideoCallPanel";

interface SessionRoomProps {
  sessionId: string;
  userId: string;
  userRole: UserRole;
}

export default function SessionRoom({
  sessionId,
  userId,
  userRole,
}: SessionRoomProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [ending, setEnding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOrJoinSession = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const existing = await fetchSessionById(sessionId);
      setSession(existing);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 404 &&
        userRole === "student"
      ) {
        try {
          const joined = await joinSession(sessionId);
          setSession(joined);
        } catch (joinErr) {
          setError(
            joinErr instanceof Error
              ? joinErr.message
              : "Unable to join session."
          );
        }
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Session not found or access denied."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [sessionId, userRole]);

  useEffect(() => {
    loadOrJoinSession();
  }, [loadOrJoinSession]);

  const refreshSessionSilent = useCallback(async () => {
    try {
      const updated = await fetchSessionById(sessionId);
      setSession(updated);
    } catch {
      // Ignore silent background refresh errors
    }
  }, [sessionId]);

  const handleSocketSessionEnded = useCallback(() => {
    setSession((prev) => (prev ? { ...prev, status: "ended" } : prev));
  }, []);

  const {
    connected,
    onlineUsers,
    language,
    messages,
    socketError,
    emitCodeChange,
    emitLanguageChange,
    emitWebRTCSignal,
    sendMessage,
    registerRemoteCodeHandler,
    registerWebRTCHandlers,
  } = useSessionSocket({
    sessionId,
    userRole,
    sessionStatus: session?.status ?? null,
    onSessionEnded: handleSocketSessionEnded,
    onPeerOnline: refreshSessionSilent,
  });

  async function handleEndSession() {
    setError(null);
    setEnding(true);
    try {
      const updated = await endSession(sessionId);
      setSession(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to end session.");
    } finally {
      setEnding(false);
    }
  }

  async function handleCopyLink() {
    await navigator.clipboard.writeText(
      `${window.location.origin}/session/${sessionId}`
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <div className="mt-8 rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
        Loading session...
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="mt-8 space-y-4 rounded-xl border border-red-500/40 bg-red-500/10 p-6">
        <p className="text-sm text-red-300">{error}</p>
        <Link
          href="/dashboard"
          className="inline-block rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800"
        >
          Back to Dashboard
        </Link>
      </div>
    );
  }

  if (!session) return null;

  const isCreatorMentor =
    userRole === "mentor" && session.mentor_id === userId;

  return (
    <div className="mt-8 space-y-6">
      {error && (
        <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </p>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-semibold">{session.title}</h2>
              <StatusBadge status={session.status} />
            </div>
            <p className="text-xs text-slate-400">
              Session ID: <code className="text-slate-300">{session.id}</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={loadOrJoinSession}
              className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Refresh
            </button>
            {isCreatorMentor && session.status !== "ended" && (
              <>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  {copied ? "Copied!" : "Copy Invite Link"}
                </button>
                <button
                  type="button"
                  onClick={handleEndSession}
                  disabled={ending}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {ending ? "Ending..." : "End Session"}
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          Participants (1-on-1)
        </h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <p className="text-xs font-medium uppercase text-indigo-400">
              Mentor
            </p>
            <p className="mt-1 text-base font-medium text-slate-100">
              {session.mentor?.full_name || "Mentor"}
            </p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <p className="text-xs font-medium uppercase text-emerald-400">
              Student
            </p>
            <p className="mt-1 text-base font-medium text-slate-100">
              {session.student?.full_name || (
                <span className="text-slate-400">
                  Waiting for student to join...
                </span>
              )}
            </p>
          </div>
        </div>
      </section>

      <VideoCallPanel
        userRole={userRole}
        sessionStatus={session.status}
        connected={connected}
        onlineUsers={onlineUsers}
        emitWebRTCSignal={emitWebRTCSignal}
        registerWebRTCHandlers={registerWebRTCHandlers}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <CollaborativeEditor
            userRole={userRole}
            sessionStatus={session.status}
            connected={connected}
            onlineUsers={onlineUsers}
            language={language}
            socketError={socketError}
            onEmitCodeChange={emitCodeChange}
            onEmitLanguageChange={emitLanguageChange}
            registerRemoteCodeHandler={registerRemoteCodeHandler}
          />
        </div>
        <div className="lg:col-span-1">
          <ChatPanel
            messages={messages}
            currentUserId={userId}
            sessionStatus={session.status}
            connected={connected}
            onSendMessage={sendMessage}
          />
        </div>
      </div>
    </div>
  );
}
