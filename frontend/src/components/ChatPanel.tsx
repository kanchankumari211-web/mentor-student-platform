"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import type { ConnectionState } from "@/hooks/useSessionSocket";
import type { ChatMessage } from "@/types/chat";
import type { SessionStatus } from "@/types/session";

interface ChatPanelProps {
  messages: ChatMessage[];
  currentUserId: string;
  sessionStatus: SessionStatus;
  connectionState: ConnectionState;
  isReplaced: boolean;
  onSendMessage: (
    content: string
  ) => Promise<{ ok?: boolean; error?: string }>;
}

function formatMessageTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function ChatPanel({
  messages,
  currentUserId,
  sessionStatus,
  connectionState,
  isReplaced,
  onSendMessage,
}: ChatPanelProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const isReadOnly = sessionStatus === "ended" || isReplaced;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function submitMessage() {
    const trimmed = draft.trim();
    if (!trimmed || sending || isReadOnly) return;

    setSendError(null);
    setSending(true);
    const result = await onSendMessage(trimmed);
    setSending(false);

    if (result.error) {
      setSendError(result.error);
      return;
    }

    setDraft("");
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    submitMessage();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitMessage();
    }
  }

  return (
    <aside className="flex h-[520px] flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-4 py-3">
        <h3 className="text-sm font-semibold text-slate-100">Session Chat</h3>
        <span className="text-xs text-slate-400">
          {isReadOnly
            ? "Read-only"
            : connectionState === "connected"
              ? "Live"
              : connectionState === "reconnecting"
                ? "Reconnecting..."
                : "Offline"}
        </span>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            No messages yet. Say hello!
          </p>
        ) : (
          messages.map((msg) => {
            if (msg.is_system) {
              return (
                <div
                  key={msg.id}
                  className="py-1 text-center text-xs italic text-slate-400"
                >
                  {msg.content} • {formatMessageTime(msg.created_at)}
                </div>
              );
            }

            const isMine = msg.sender_id === currentUserId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isMine ? "items-end" : "items-start"
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="font-medium text-slate-300">
                    {isMine ? "You" : msg.sender_name}
                  </span>
                  <span>{formatMessageTime(msg.created_at)}</span>
                </div>
                <div
                  className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${
                    isMine
                      ? "bg-indigo-600 text-white"
                      : "border border-slate-700 bg-slate-800 text-slate-100"
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {sendError && (
        <div className="border-t border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-300">
          {sendError}
        </div>
      )}

      <form
        onSubmit={handleFormSubmit}
        className="border-t border-slate-800 bg-slate-950/60 p-3"
      >
        {isReadOnly ? (
          <p className="py-2 text-center text-xs text-slate-500">
            {isReplaced
              ? "Session opened in another tab. Chat is disabled here."
              : "This session has ended. Chat is read-only."}
          </p>
        ) : (
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              maxLength={1000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending}
              placeholder="Type a message (Enter to send, Shift+Enter for new line)"
              className="flex-1 resize-none rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? "..." : "Send"}
            </button>
          </div>
        )}
      </form>
    </aside>
  );
}
