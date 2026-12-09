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
  const [endedReason, setEndedReason] = useState<string | null>(null);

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

  const handleSocketSessionEnded = useCallback((reason?: string) => {
    setSession((prev) => (prev ? { ...prev, status: "ended" } : prev));
    if (reason) {
      setEndedReason(reason);
    }
  }, []);

  const {
    connected,
    connectionState,
    onlineUsers,
    language,
    messages,
    socketError,
    replacedMessage,
    isReplaced,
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
      setEndedReason("Session ended by mentor.");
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
      <div className="mt-6 space-y-4">
        <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-300">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
          Loading session workspace...
        </div>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="mt-6 space-y-4 rounded-xl border border-red-500/40 bg-red-500/10 p-6">
        <p className="text-sm font-medium text-red-300">{error}</p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={loadOrJoinSession}
            className="rounded-lg bg-slate-800 px-4 py-2 text-sm text-slate-100 hover:bg-slate-700"
          >
            Try Again
          </button>
          <Link
            href="/dashboard"
            className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  if (!session) return null;

  const isCreatorMentor =
    userRole === "mentor" && session.mentor_id === userId;

  return (
    <div className="mt-6 space-y-4">
      {connectionState === "reconnecting" &&
        session.status !== "ended" &&
        !isReplaced && (
          <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-amber-300 border-t-transparent" />
            <span>
              Reconnecting... Your editor, chat, and video will resume
              automatically once your network returns.
            </span>
          </div>
        )}

      {replacedMessage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <span>{replacedMessage}</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-500"
          >
            Use This Tab Instead
          </button>
        </div>
      )}

      {session.status === "ended" && (
        <div className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm text-slate-300">
          {endedReason ||
            "This session has ended. Editor and chat are read-only."}
        </div>
      )}

      {error && (
        <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </p>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-semibold sm:text-xl">
                {session.title}
              </h2>
              <StatusBadge status={session.status} />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
              <span>
                <strong className="text-indigo-300">Mentor:</strong>{" "}
                {session.mentor?.full_name || "Mentor"}
              </span>
              <span>
                <strong className="text-emerald-300">Student:</strong>{" "}
                {session.student?.full_name || "Waiting for student..."}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadOrJoinSession}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Refresh
            </button>
            {isCreatorMentor && session.status !== "ended" && (
              <>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  {copied ? "Copied!" : "Copy Invite Link"}
                </button>
                <button
                  type="button"
                  onClick={handleEndSession}
                  disabled={ending}
                  className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {ending ? "Ending..." : "End Session"}
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <VideoCallPanel
        userRole={userRole}
        sessionStatus={session.status}
        connected={connected}
        isReplaced={isReplaced}
        onlineUsers={onlineUsers}
        emitWebRTCSignal={emitWebRTCSignal}
        registerWebRTCHandlers={registerWebRTCHandlers}
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="md:col-span-8">
          <CollaborativeEditor
            userRole={userRole}
            sessionStatus={session.status}
            connectionState={connectionState}
            isReplaced={isReplaced}
            onlineUsers={onlineUsers}
            language={language}
            socketError={socketError}
            onEmitCodeChange={emitCodeChange}
            onEmitLanguageChange={emitLanguageChange}
            registerRemoteCodeHandler={registerRemoteCodeHandler}
          />
        </div>
        <div className="md:col-span-4">
          <ChatPanel
            messages={messages}
            currentUserId={userId}
            sessionStatus={session.status}
            connectionState={connectionState}
            isReplaced={isReplaced}
            onSendMessage={sendMessage}
          />
        </div>
      </div>
    </div>
  );
}
