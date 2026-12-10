"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { fetchSessionMessages } from "@/lib/api/sessions";
import { getBackendUrl } from "@/lib/config";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/types/auth";
import type { ChatMessage } from "@/types/chat";
import type { SessionStatus } from "@/types/session";

function formatSocketError(message?: string): string {
  if (!message) {
    return "Cannot reach the server. Please try again in a moment.";
  }
  const lower = message.toLowerCase();
  if (
    lower.includes("xhr poll error") ||
    lower.includes("websocket error") ||
    lower.includes("failed to fetch") ||
    lower.includes("timeout") ||
    lower.includes("network")
  ) {
    return "Cannot reach the server. Please try again in a moment.";
  }
  return message;
}

export type ConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";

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
  onSessionEnded: (reason?: string) => void;
  onPeerOnline?: () => void;
}

export function useSessionSocket({
  sessionId,
  userRole,
  sessionStatus,
  onSessionEnded,
  onPeerOnline,
}: UseSessionSocketOptions) {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [language, setLanguage] = useState("javascript");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [socketError, setSocketError] = useState<string | null>(null);
  const [replacedMessage, setReplacedMessage] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const remoteCodeHandlerRef = useRef<((code: string) => void) | null>(null);
  const pendingCodeRef = useRef<string | null>(null);
  const webrtcHandlersRef = useRef<WebRTCSignalingHandlers | null>(null);
  const peerWasOnlineRef = useRef(false);
  const replacedRef = useRef(false);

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
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setConnectionState("disconnected");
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
    let unsubscribeAuth: (() => void) | null = null;
    replacedRef.current = false;
    setReplacedMessage(null);
    setConnectionState("connecting");

    async function connectSocket() {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (cancelled) return;

      if (!session?.access_token) {
        setConnectionState("disconnected");
        setSocketError("Missing auth token for real-time session.");
        return;
      }

      let backendUrl: string;
      try {
        backendUrl = getBackendUrl();
      } catch (err) {
        setConnectionState("disconnected");
        setSocketError(
          err instanceof Error
            ? err.message
            : "Backend server URL is not configured."
        );
        return;
      }

      socket = io(backendUrl, {
        auth: { token: session.access_token },
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
      });
      socketRef.current = socket;

      const { data: authListener } = supabase.auth.onAuthStateChange(
        (_event, nextSession) => {
          if (!socket || !nextSession?.access_token) return;
          socket.auth = { token: nextSession.access_token };
          if (socket.connected) {
            socket.emit("refresh-auth", { token: nextSession.access_token });
          }
        }
      );
      unsubscribeAuth = () => authListener.subscription.unsubscribe();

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
        setConnectionState("connected");
        setSocketError(null);
        socket?.emit("join-session", { sessionId });
      });

      socket.on("disconnect", () => {
        if (replacedRef.current) {
          setConnectionState("disconnected");
        } else {
          setConnectionState("reconnecting");
        }
      });

      socket.io.on("reconnect_attempt", () => {
        if (!replacedRef.current) {
          setConnectionState("reconnecting");
        }
      });

      socket.on("connect_error", (err) => {
        if (!replacedRef.current) {
          setConnectionState("reconnecting");
          setSocketError(formatSocketError(err?.message));
        }
      });

      socket.on("session-error", ({ message }: { message?: string }) => {
        setSocketError(message || "Session room error.");
      });

      socket.on("session-replaced", ({ message }: { message?: string }) => {
        replacedRef.current = true;
        setReplacedMessage(
          message ||
            "You opened this session in another tab. This tab has been disconnected."
        );
        setConnectionState("disconnected");
        setOnlineUsers([]);
        socket?.disconnect();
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

      socket.on("session-ended", ({ reason }: { reason?: string } = {}) => {
        setConnectionState("disconnected");
        setOnlineUsers([]);
        onSessionEndedRef.current(reason);
      });
    }

    connectSocket();

    return () => {
      cancelled = true;
      unsubscribeAuth?.();
      if (socket) {
        socket.io.off("reconnect_attempt");
        socket.removeAllListeners();
        socket.disconnect();
      }
      socketRef.current = null;
    };
  }, [sessionId, sessionStatus, userRole]);

  const emitCodeChange = useCallback(
    (code: string) => {
      if (replacedRef.current) return;
      socketRef.current?.emit("code-change", { sessionId, code });
    },
    [sessionId]
  );

  const emitLanguageChange = useCallback(
    (nextLanguage: string) => {
      if (replacedRef.current) return;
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
      if (replacedRef.current) return;
      socketRef.current?.emit(event, { sessionId, ...(payload ?? {}) });
    },
    [sessionId]
  );

  const sendMessage = useCallback(
    (content: string): Promise<{ ok?: boolean; error?: string }> => {
      return new Promise((resolve) => {
        if (replacedRef.current) {
          resolve({ error: "This tab was replaced by another connection." });
          return;
        }
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          resolve({ error: "Not connected to session chat. Reconnecting..." });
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
    connected: connectionState === "connected",
    connectionState,
    onlineUsers,
    language,
    messages,
    socketError,
    replacedMessage,
    isReplaced: Boolean(replacedMessage),
    emitCodeChange,
    emitLanguageChange,
    emitWebRTCSignal,
    sendMessage,
    registerRemoteCodeHandler,
    registerWebRTCHandlers,
  };
}
