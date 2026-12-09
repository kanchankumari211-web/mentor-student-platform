"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { fetchSessionMessages } from "@/lib/api/sessions";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/types/auth";
import type { ChatMessage } from "@/types/chat";
import type { SessionStatus } from "@/types/session";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000";

export interface OnlineUser {
  userId: string;
  role: UserRole;
  fullName: string;
}

export interface WebRTCSignalingHandlers {
  onPeerJoined?: (data: { userId: string; role: UserRole }) => void;
  onPeerLeft?: (data: { userId: string; role: UserRole }) => void;
  onReady?: (data: { senderId: string; role: UserRole }) => void;
  onOffer?: (data: {
    offer: RTCSessionDescriptionInit;
    senderId: string;
  }) => void;
  onAnswer?: (data: {
    answer: RTCSessionDescriptionInit;
    senderId: string;
  }) => void;
  onIceCandidate?: (data: {
    candidate: RTCIceCandidateInit;
    senderId: string;
  }) => void;
  onHangup?: (data: { senderId: string; role: UserRole }) => void;
}

export type WebRTCSignalEvent =
  | "webrtc-ready"
  | "webrtc-offer"
  | "webrtc-answer"
  | "webrtc-ice-candidate"
  | "webrtc-hangup";

interface UseSessionSocketOptions {
  sessionId: string;
  userRole: UserRole;
  sessionStatus: SessionStatus | null;
  onSessionEnded: () => void;
  onPeerOnline?: () => void;
}

export function useSessionSocket({
  sessionId,
  userRole,
  sessionStatus,
  onSessionEnded,
  onPeerOnline,
}: UseSessionSocketOptions) {
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [language, setLanguage] = useState("javascript");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [socketError, setSocketError] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const remoteCodeHandlerRef = useRef<((code: string) => void) | null>(null);
  const pendingCodeRef = useRef<string | null>(null);
  const webrtcHandlersRef = useRef<WebRTCSignalingHandlers | null>(null);
  const peerWasOnlineRef = useRef(false);

  const onSessionEndedRef = useRef(onSessionEnded);
  onSessionEndedRef.current = onSessionEnded;

  const onPeerOnlineRef = useRef(onPeerOnline);
  onPeerOnlineRef.current = onPeerOnline;

  const registerRemoteCodeHandler = useCallback(
    (handler: ((code: string) => void) | null) => {
      remoteCodeHandlerRef.current = handler;
      if (handler && pendingCodeRef.current !== null) {
        const pending = pendingCodeRef.current;
        pendingCodeRef.current = null;
        handler(pending);
      }
    },
    []
  );

  const registerWebRTCHandlers = useCallback(
    (handlers: WebRTCSignalingHandlers | null) => {
      webrtcHandlersRef.current = handlers;
    },
    []
  );

  useEffect(() => {
    if (!sessionStatus) {
      return;
    }

    if (sessionStatus === "ended") {
      socketRef.current?.disconnect();
      socketRef.current = null;
      setConnected(false);
      setOnlineUsers([]);

      let cancelled = false;
      fetchSessionMessages(sessionId)
        .then((history) => {
          if (!cancelled) setMessages(history);
        })
        .catch(() => {
          // Keep any messages already in view
        });

      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    let socket: Socket | null = null;

    async function connectSocket() {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (cancelled) return;

      if (!session?.access_token) {
        setSocketError("Missing auth token for real-time session.");
        return;
      }

      socket = io(BACKEND_URL, {
        auth: { token: session.access_token },
        transports: ["websocket", "polling"],
      });
      socketRef.current = socket;

      const handlePresence = (users: OnlineUser[]) => {
        setOnlineUsers(users);
        const peerRole: UserRole =
          userRole === "mentor" ? "student" : "mentor";
        const peerOnlineNow = users.some((u) => u.role === peerRole);
        if (peerOnlineNow && !peerWasOnlineRef.current) {
          onPeerOnlineRef.current?.();
        }
        peerWasOnlineRef.current = peerOnlineNow;
      };

      const deliverRemoteCode = (code: string) => {
        if (remoteCodeHandlerRef.current) {
          remoteCodeHandlerRef.current(code);
        } else {
          pendingCodeRef.current = code;
        }
      };

      socket.on("connect", () => {
        setConnected(true);
        setSocketError(null);
        socket?.emit("join-session", { sessionId });
      });

      socket.on("disconnect", () => {
        setConnected(false);
      });

      socket.on("connect_error", (err) => {
        setConnected(false);
        setSocketError(err?.message || "Socket connection failed.");
      });

      socket.on("session-error", ({ message }: { message?: string }) => {
        setSocketError(message || "Session room error.");
      });

      socket.on(
        "session-state",
        ({
          code,
          language: initialLang,
          onlineUsers: users,
          messages: history,
        }: {
          code: string;
          language: string;
          onlineUsers: OnlineUser[];
          messages?: ChatMessage[];
        }) => {
          if (initialLang) setLanguage(initialLang);
          if (typeof code === "string") deliverRemoteCode(code);
          if (Array.isArray(users)) handlePresence(users);
          if (Array.isArray(history)) setMessages(history);
        }
      );

      socket.on(
        "presence-update",
        ({ onlineUsers: users }: { onlineUsers: OnlineUser[] }) => {
          if (Array.isArray(users)) handlePresence(users);
        }
      );

      socket.on("code-change", ({ code }: { code: string }) => {
        if (typeof code === "string") {
          deliverRemoteCode(code);
        }
      });

      socket.on(
        "language-change",
        ({ language: nextLang }: { language: string }) => {
          if (nextLang) {
            setLanguage(nextLang);
          }
        }
      );

      socket.on("new-message", (msg: ChatMessage) => {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
      });

      // WebRTC signaling events
      socket.on("peer-joined", (data: { userId: string; role: UserRole }) => {
        webrtcHandlersRef.current?.onPeerJoined?.(data);
      });

      socket.on("peer-left", (data: { userId: string; role: UserRole }) => {
        webrtcHandlersRef.current?.onPeerLeft?.(data);
      });

      socket.on(
        "webrtc-ready",
        (data: { senderId: string; role: UserRole }) => {
          webrtcHandlersRef.current?.onReady?.(data);
        }
      );

      socket.on(
        "webrtc-offer",
        (data: { offer: RTCSessionDescriptionInit; senderId: string }) => {
          webrtcHandlersRef.current?.onOffer?.(data);
        }
      );

      socket.on(
        "webrtc-answer",
        (data: { answer: RTCSessionDescriptionInit; senderId: string }) => {
          webrtcHandlersRef.current?.onAnswer?.(data);
        }
      );

      socket.on(
        "webrtc-ice-candidate",
        (data: { candidate: RTCIceCandidateInit; senderId: string }) => {
          webrtcHandlersRef.current?.onIceCandidate?.(data);
        }
      );

      socket.on(
        "webrtc-hangup",
        (data: { senderId: string; role: UserRole }) => {
          webrtcHandlersRef.current?.onHangup?.(data);
        }
      );

      socket.on("session-ended", () => {
        setConnected(false);
        setOnlineUsers([]);
        onSessionEndedRef.current();
      });
    }

    connectSocket();

    return () => {
      cancelled = true;
      socket?.disconnect();
      socketRef.current = null;
    };
  }, [sessionId, sessionStatus, userRole]);

  const emitCodeChange = useCallback(
    (code: string) => {
      socketRef.current?.emit("code-change", { sessionId, code });
    },
    [sessionId]
  );

  const emitLanguageChange = useCallback(
    (nextLanguage: string) => {
      setLanguage(nextLanguage);
      socketRef.current?.emit("language-change", {
        sessionId,
        language: nextLanguage,
      });
    },
    [sessionId]
  );

  const emitWebRTCSignal = useCallback(
    (event: WebRTCSignalEvent, payload?: Record<string, unknown>) => {
      socketRef.current?.emit(event, { sessionId, ...(payload ?? {}) });
    },
    [sessionId]
  );

  const sendMessage = useCallback(
    (content: string): Promise<{ ok?: boolean; error?: string }> => {
      return new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          resolve({ error: "Not connected to session chat." });
          return;
        }
        socket.emit(
          "send-message",
          { sessionId, content },
          (response?: { ok?: boolean; error?: string }) => {
            resolve(response || { ok: true });
          }
        );
      });
    },
    [sessionId]
  );

  return {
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
  };
}
