"use client";

import { ChangeEvent, useCallback, useEffect, useRef } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import type { ConnectionState, OnlineUser } from "@/hooks/useSessionSocket";
import { EDITOR_LANGUAGES } from "@/lib/editorLanguages";
import type { UserRole } from "@/types/auth";
import type { SessionStatus } from "@/types/session";

const THROTTLE_MS = 150;

interface CollaborativeEditorProps {
  userRole: UserRole;
  sessionStatus: SessionStatus;
  connectionState: ConnectionState;
  isReplaced: boolean;
  onlineUsers: OnlineUser[];
  language: string;
  socketError: string | null;
  onEmitCodeChange: (code: string) => void;
  onEmitLanguageChange: (language: string) => void;
  registerRemoteCodeHandler: (handler: ((code: string) => void) | null) => void;
}

export default function CollaborativeEditor({
  userRole,
  sessionStatus,
  connectionState,
  isReplaced,
  onlineUsers,
  language,
  socketError,
  onEmitCodeChange,
  onEmitLanguageChange,
  registerRemoteCodeHandler,
}: CollaborativeEditorProps) {
  const isReadOnly = sessionStatus === "ended" || isReplaced;
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const isRemoteUpdateRef = useRef(false);
  const pendingRemoteCodeRef = useRef<string | null>(null);
  const latestCodeRef = useRef("");
  const lastEmitTimeRef = useRef(0);
  const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyRemoteCode = useCallback((remoteCode: string) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) {
      pendingRemoteCodeRef.current = remoteCode;
      return;
    }

    const currentCode = model.getValue();
    if (currentCode === remoteCode) return;

    // Replace only the minimal changed slice so the local cursor stays stable
    let start = 0;
    const minLen = Math.min(currentCode.length, remoteCode.length);
    while (start < minLen && currentCode[start] === remoteCode[start]) {
      start++;
    }

    let oldEnd = currentCode.length;
    let newEnd = remoteCode.length;
    while (
      oldEnd > start &&
      newEnd > start &&
      currentCode[oldEnd - 1] === remoteCode[newEnd - 1]
    ) {
      oldEnd--;
      newEnd--;
    }

    const startPos = model.getPositionAt(start);
    const endPos = model.getPositionAt(oldEnd);
    const selection = editor.getSelection();

    isRemoteUpdateRef.current = true;
    try {
      model.pushEditOperations(
        [],
        [
          {
            range: {
              startLineNumber: startPos.lineNumber,
              startColumn: startPos.column,
              endLineNumber: endPos.lineNumber,
              endColumn: endPos.column,
            },
            text: remoteCode.slice(start, newEnd),
          },
        ],
        () => null
      );
      if (selection) {
        editor.setSelection(selection);
      }
    } finally {
      isRemoteUpdateRef.current = false;
    }
  }, []);

  useEffect(() => {
    registerRemoteCodeHandler(applyRemoteCode);
    return () => {
      registerRemoteCodeHandler(null);
      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
        throttleTimerRef.current = null;
      }
    };
  }, [registerRemoteCodeHandler, applyRemoteCode]);

  const handleEditorMount: OnMount = (editor) => {
    editorRef.current = editor;
    if (pendingRemoteCodeRef.current !== null) {
      const pending = pendingRemoteCodeRef.current;
      pendingRemoteCodeRef.current = null;
      applyRemoteCode(pending);
    }
  };

  function handleEditorChange(value: string | undefined) {
    if (isRemoteUpdateRef.current || isReadOnly) return;

    const nextCode = value ?? "";
    latestCodeRef.current = nextCode;

    const now = Date.now();
    const remaining = THROTTLE_MS - (now - lastEmitTimeRef.current);

    if (remaining <= 0) {
      if (throttleTimerRef.current) {
        clearTimeout(throttleTimerRef.current);
        throttleTimerRef.current = null;
      }
      lastEmitTimeRef.current = now;
      onEmitCodeChange(nextCode);
    } else if (!throttleTimerRef.current) {
      throttleTimerRef.current = setTimeout(() => {
        throttleTimerRef.current = null;
        lastEmitTimeRef.current = Date.now();
        onEmitCodeChange(latestCodeRef.current);
      }, remaining);
    }
  }

  function handleLanguageChange(e: ChangeEvent<HTMLSelectElement>) {
    onEmitLanguageChange(e.target.value);
  }

  const peerRole: UserRole = userRole === "mentor" ? "student" : "mentor";
  const peerLabel = peerRole === "mentor" ? "Mentor" : "Student";
  const isPeerOnline = onlineUsers.some((u) => u.role === peerRole);

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="editor-language"
            className="text-xs font-medium text-slate-400"
          >
            Language
          </label>
          <select
            id="editor-language"
            value={language}
            onChange={handleLanguageChange}
            disabled={isReadOnly}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-100 outline-none focus:border-indigo-500 disabled:opacity-50"
          >
            {EDITOR_LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
              connectionState === "connected"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : connectionState === "reconnecting" ||
                    connectionState === "connecting"
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  : "border-slate-700 bg-slate-900 text-slate-400"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connectionState === "connected"
                  ? "bg-emerald-400"
                  : connectionState === "reconnecting" ||
                      connectionState === "connecting"
                    ? "bg-amber-400"
                    : "bg-slate-500"
              }`}
            />
            {connectionState === "connected"
              ? "Connected"
              : connectionState === "reconnecting"
                ? "Reconnecting..."
                : connectionState === "connecting"
                  ? "Connecting..."
                  : "Disconnected"}
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
              isPeerOnline
                ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-300"
                : "border-slate-800 bg-slate-900 text-slate-500"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isPeerOnline ? "bg-indigo-400" : "bg-slate-600"
              }`}
            />
            {peerLabel} is {isPeerOnline ? "online" : "offline"}
          </span>
        </div>
      </div>

      {socketError && (
        <div className="border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-300">
          {socketError}
        </div>
      )}

      <div className="h-[520px] w-full">
        <Editor
          height="100%"
          width="100%"
          theme="vs-dark"
          language={language}
          defaultValue=""
          onMount={handleEditorMount}
          onChange={handleEditorChange}
          options={{
            readOnly: isReadOnly,
            minimap: { enabled: false },
            fontSize: 14,
            tabSize: 2,
            automaticLayout: true,
            scrollBeyondLastLine: false,
          }}
        />
      </div>
    </section>
  );
}
