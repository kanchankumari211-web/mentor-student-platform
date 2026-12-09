import { env } from "../config/env.js";
import { authenticateWithSupabaseToken } from "../lib/supabaseAuth.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_LANGUAGES = new Set([
  "javascript",
  "typescript",
  "python",
  "java",
  "cpp",
  "html",
  "css",
]);

const MAX_MESSAGE_LENGTH = 1000;
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 3000;
const MAX_DURATION_MS = env.sessionMaxDurationMinutes * 60 * 1000;
const IDLE_TIMEOUT_MS = env.sessionIdleTimeoutMinutes * 60 * 1000;

// In-memory store per active session:
// sessionId -> {
//   code: string,
//   language: string,
//   createdAt: string,
//   onlineUsers: Map<userId, { userId, role, fullName, socketId }>,
//   lastSupabase: SupabaseClient | null,
//   maxDurationTimer: Timeout | null,
//   idleTimer: Timeout | null,
// }
const sessionStates = new Map();

// Per-user sliding window timestamps for chat rate limiting: userId -> number[]
const messageRateMap = new Map();

function getRoomName(sessionId) {
  return `session:${sessionId}`;
}

function getDisplayName(user) {
  return user?.full_name || user?.email || user?.role || "User";
}

function createSystemMessage(content) {
  return {
    id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    sender_id: null,
    sender_name: "System",
    content,
    created_at: new Date().toISOString(),
    is_system: true,
  };
}

function isRateLimited(userId) {
  const now = Date.now();
  const timestamps = (messageRateMap.get(userId) || []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX) {
    messageRateMap.set(userId, timestamps);
    return true;
  }
  timestamps.push(now);
  messageRateMap.set(userId, timestamps);
  return false;
}

function getOnlineUsersList(state) {
  return Array.from(state.onlineUsers.values()).map(
    ({ userId, role, fullName }) => ({
      userId,
      role,
      fullName,
    })
  );
}

function clearSessionTimers(state) {
  if (state.maxDurationTimer) {
    clearTimeout(state.maxDurationTimer);
    state.maxDurationTimer = null;
  }
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
}

async function autoEndSession(io, sessionId, reason) {
  const state = sessionStates.get(sessionId);
  if (!state) return;

  if (state.lastSupabase) {
    try {
      const { error } = await state.lastSupabase
        .from("sessions")
        .update({
          status: "ended",
          ended_at: new Date().toISOString(),
        })
        .eq("id", sessionId)
        .neq("status", "ended");

      if (error) {
        console.warn(
          `Could not persist timeout for session ${sessionId}:`,
          error.message
        );
      }
    } catch (err) {
      console.warn(
        `Timeout DB update failed for session ${sessionId}:`,
        err?.message
      );
    }
  }

  endSessionSockets(io, sessionId, reason);
}

function scheduleIdleTimeout(io, sessionId, state) {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
  }
  state.idleTimer = setTimeout(() => {
    autoEndSession(
      io,
      sessionId,
      `Session ended after ${env.sessionIdleTimeoutMinutes} minutes with no participants online.`
    );
  }, IDLE_TIMEOUT_MS);
}

function scheduleMaxDurationTimeout(io, sessionId, state, createdAt) {
  if (state.maxDurationTimer) {
    clearTimeout(state.maxDurationTimer);
  }
  const elapsed = Date.now() - new Date(createdAt).getTime();
  const remaining = Math.max(0, MAX_DURATION_MS - elapsed);

  state.maxDurationTimer = setTimeout(() => {
    autoEndSession(
      io,
      sessionId,
      `Session timed out after reaching the ${env.sessionMaxDurationMinutes}-minute limit.`
    );
  }, remaining);
}

function removeSocketFromSession(io, socket) {
  const sessionId = socket.data.sessionId;
  if (!sessionId) return;

  const state = sessionStates.get(sessionId);
  const room = getRoomName(sessionId);
  socket.leave(room);
  socket.data.sessionId = null;

  if (!state) return;

  const user = socket.data.user;
  const userId = user?.id;
  const entry = userId ? state.onlineUsers.get(userId) : null;
  let userWentOffline = false;

  if (entry && entry.socketId === socket.id) {
    state.onlineUsers.delete(userId);
    userWentOffline = true;
  }

  io.to(room).emit("presence-update", {
    onlineUsers: getOnlineUsersList(state),
  });

  if (userWentOffline) {
    io.to(room).emit("peer-left", {
      userId: user.id,
      role: user.role,
    });
    io.to(room).emit(
      "new-message",
      createSystemMessage(`${getDisplayName(user)} left`)
    );
  }

  if (state.onlineUsers.size === 0) {
    scheduleIdleTimeout(io, sessionId, state);
  }
}

export function endSessionSockets(
  io,
  sessionId,
  reason = "Session ended by mentor."
) {
  const room = getRoomName(sessionId);
  const state = sessionStates.get(sessionId);
  if (state) {
    clearSessionTimers(state);
    state.onlineUsers.clear();
    state.lastSupabase = null;
    sessionStates.delete(sessionId);
  }

  if (io) {
    io.to(room).emit("session-ended", { sessionId, reason });
    setTimeout(() => {
      io.in(room).disconnectSockets(true);
    }, 50);
  }
}

export function registerSessionHandlers(io) {
  io.on("connection", (socket) => {
    const user = socket.data.user;
    console.log(`Socket connected: ${socket.id} (user: ${user.id})`);
    socket.emit("authenticated", { user });

    socket.on("refresh-auth", async ({ token } = {}) => {
      if (typeof token !== "string" || !token.trim()) return;
      try {
        const { supabase } = await authenticateWithSupabaseToken(token.trim());
        socket.data.supabase = supabase;
        const state = socket.data.sessionId
          ? sessionStates.get(socket.data.sessionId)
          : null;
        if (state) {
          state.lastSupabase = supabase;
        }
      } catch {
        // Ignore invalid refresh token attempts; next reconnect will reject
      }
    });

    socket.on("join-session", async (payload, ack) => {
      try {
        const sessionId =
          typeof payload === "string" ? payload : payload?.sessionId;

        if (!sessionId || !UUID_REGEX.test(sessionId)) {
          const message = "Invalid session ID.";
          socket.emit("session-error", { message });
          if (typeof ack === "function") ack({ error: message });
          return;
        }

        const { data: session, error } = await socket.data.supabase
          .from("sessions")
          .select(
            "id, mentor_id, student_id, status, language, code_content, created_at"
          )
          .eq("id", sessionId)
          .maybeSingle();

        if (error) {
          const message = `Failed to verify session access: ${error.message}`;
          socket.emit("session-error", { message });
          if (typeof ack === "function") ack({ error: message });
          return;
        }

        const isParticipant =
          session &&
          (session.mentor_id === user.id || session.student_id === user.id);

        if (!isParticipant) {
          const message = "You are not a participant in this session.";
          socket.emit("session-error", { message });
          if (typeof ack === "function") ack({ error: message });
          return;
        }

        if (session.status === "ended") {
          const message = "This session has already ended.";
          socket.emit("session-ended", { sessionId, reason: message });
          if (typeof ack === "function") ack({ error: message });
          return;
        }

        const elapsedMs = Date.now() - new Date(session.created_at).getTime();
        if (elapsedMs >= MAX_DURATION_MS) {
          const reason = `Session timed out after reaching the ${env.sessionMaxDurationMinutes}-minute limit.`;
          await socket.data.supabase
            .from("sessions")
            .update({ status: "ended", ended_at: new Date().toISOString() })
            .eq("id", sessionId)
            .neq("status", "ended");
          endSessionSockets(io, sessionId, reason);
          socket.emit("session-ended", { sessionId, reason });
          if (typeof ack === "function") ack({ error: reason });
          return;
        }

        if (socket.data.sessionId && socket.data.sessionId !== sessionId) {
          removeSocketFromSession(io, socket);
        }

        let state = sessionStates.get(sessionId);
        if (!state) {
          const initialLanguage = ALLOWED_LANGUAGES.has(session.language)
            ? session.language
            : "javascript";
          state = {
            code: session.code_content ?? "",
            language: initialLanguage,
            createdAt: session.created_at,
            onlineUsers: new Map(),
            lastSupabase: socket.data.supabase,
            maxDurationTimer: null,
            idleTimer: null,
          };
          sessionStates.set(sessionId, state);
          scheduleMaxDurationTimeout(io, sessionId, state, session.created_at);
        } else {
          state.lastSupabase = socket.data.supabase;
          if (state.idleTimer) {
            clearTimeout(state.idleTimer);
            state.idleTimer = null;
          }
        }

        const { data: historyRows, error: historyError } =
          await socket.data.supabase
            .from("messages")
            .select(
              "id, sender_id, content, is_system, created_at, sender:profiles!messages_sender_id_fkey(full_name, email, role)"
            )
            .eq("session_id", sessionId)
            .order("created_at", { ascending: false })
            .limit(50);

        if (historyError) {
          console.error("Failed to fetch chat history:", historyError.message);
        }

        const messages = (historyRows || [])
          .reverse()
          .map((row) => ({
            id: row.id,
            sender_id: row.sender_id,
            sender_name:
              row.sender?.full_name ||
              row.sender?.email ||
              row.sender?.role ||
              "User",
            content: row.content,
            created_at: row.created_at,
            is_system: Boolean(row.is_system),
          }));

        const room = getRoomName(sessionId);

        // Enforce one active tab/connection per user per session by replacing any older socket
        const existingEntry = state.onlineUsers.get(user.id);
        let userNewlyJoined = false;
        if (existingEntry && existingEntry.socketId !== socket.id) {
          const oldSocket = io.sockets.sockets.get(existingEntry.socketId);
          if (oldSocket) {
            oldSocket.data.replaced = true;
            oldSocket.emit("session-replaced", {
              message:
                "You opened this session in another tab. This tab has been disconnected.",
            });
            oldSocket.leave(room);
            oldSocket.data.sessionId = null;
            setTimeout(() => oldSocket.disconnect(true), 50);
          }
        } else if (!existingEntry) {
          userNewlyJoined = true;
        }

        socket.join(room);
        socket.data.sessionId = sessionId;
        socket.data.replaced = false;

        state.onlineUsers.set(user.id, {
          userId: user.id,
          role: user.role,
          fullName: getDisplayName(user),
          socketId: socket.id,
        });

        const onlineUsers = getOnlineUsersList(state);

        socket.emit("session-state", {
          code: state.code,
          language: state.language,
          onlineUsers,
          messages,
        });

        io.to(room).emit("presence-update", { onlineUsers });

        if (userNewlyJoined) {
          socket.to(room).emit("peer-joined", {
            userId: user.id,
            role: user.role,
            fullName: getDisplayName(user),
          });
          io.to(room).emit(
            "new-message",
            createSystemMessage(`${getDisplayName(user)} joined`)
          );
        }

        if (typeof ack === "function") {
          ack({ ok: true, code: state.code, language: state.language });
        }
      } catch (err) {
        const message = err?.message || "Failed to join session room.";
        socket.emit("session-error", { message });
        if (typeof ack === "function") ack({ error: message });
      }
    });

    socket.on("code-change", ({ sessionId, code } = {}) => {
      if (
        !sessionId ||
        socket.data.sessionId !== sessionId ||
        typeof code !== "string"
      ) {
        return;
      }

      const state = sessionStates.get(sessionId);
      if (!state) return;

      state.code = code;
      socket.to(getRoomName(sessionId)).emit("code-change", {
        code,
        senderId: user.id,
      });
    });

    socket.on("language-change", ({ sessionId, language } = {}) => {
      if (
        !sessionId ||
        socket.data.sessionId !== sessionId ||
        !ALLOWED_LANGUAGES.has(language)
      ) {
        return;
      }

      const state = sessionStates.get(sessionId);
      if (!state) return;

      state.language = language;
      socket.to(getRoomName(sessionId)).emit("language-change", {
        language,
        senderId: user.id,
      });
    });

    socket.on("send-message", async (payload, ack) => {
      const replyError = (message) => {
        if (typeof ack === "function") {
          ack({ error: message });
        } else {
          socket.emit("chat-error", { message });
        }
      };

      try {
        const sessionId = payload?.sessionId;
        const rawContent = payload?.content;

        if (
          !sessionId ||
          !UUID_REGEX.test(sessionId) ||
          socket.data.sessionId !== sessionId
        ) {
          return replyError("You are not connected to this session.");
        }

        if (typeof rawContent !== "string") {
          return replyError("Message must be text.");
        }

        const content = rawContent.trim();
        if (!content) {
          return replyError("Message cannot be empty.");
        }

        if (content.length > MAX_MESSAGE_LENGTH) {
          return replyError(
            `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`
          );
        }

        if (isRateLimited(user.id)) {
          return replyError(
            "Too many messages sent. Please wait a few seconds."
          );
        }

        const { data: session, error: sessionError } =
          await socket.data.supabase
            .from("sessions")
            .select("id, mentor_id, student_id, status")
            .eq("id", sessionId)
            .maybeSingle();

        if (sessionError) {
          return replyError(`Failed to verify session: ${sessionError.message}`);
        }

        const isParticipant =
          session &&
          (session.mentor_id === user.id || session.student_id === user.id);

        if (!isParticipant) {
          return replyError("You are not a participant in this session.");
        }

        if (session.status === "ended") {
          return replyError("Cannot send messages after the session has ended.");
        }

        const { data: saved, error: insertError } = await socket.data.supabase
          .from("messages")
          .insert({
            session_id: sessionId,
            sender_id: user.id,
            content,
            is_system: false,
          })
          .select("id, sender_id, content, created_at")
          .single();

        if (insertError || !saved) {
          return replyError(
            insertError?.message || "Failed to save message."
          );
        }

        const messagePayload = {
          id: saved.id,
          sender_id: saved.sender_id,
          sender_name: getDisplayName(user),
          content: saved.content,
          created_at: saved.created_at,
          is_system: false,
        };

        io.to(getRoomName(sessionId)).emit("new-message", messagePayload);

        if (typeof ack === "function") {
          ack({ ok: true, message: messagePayload });
        }
      } catch (err) {
        replyError(err?.message || "Failed to send message.");
      }
    });

    // WebRTC 1-on-1 signaling (server only relays; no media processed/stored)
    socket.on("webrtc-ready", ({ sessionId } = {}) => {
      if (!sessionId || socket.data.sessionId !== sessionId) return;
      socket.to(getRoomName(sessionId)).emit("webrtc-ready", {
        senderId: user.id,
        role: user.role,
      });
    });

    socket.on("webrtc-offer", ({ sessionId, offer } = {}) => {
      if (!sessionId || socket.data.sessionId !== sessionId || !offer) return;
      socket.to(getRoomName(sessionId)).emit("webrtc-offer", {
        offer,
        senderId: user.id,
      });
    });

    socket.on("webrtc-answer", ({ sessionId, answer } = {}) => {
      if (!sessionId || socket.data.sessionId !== sessionId || !answer) return;
      socket.to(getRoomName(sessionId)).emit("webrtc-answer", {
        answer,
        senderId: user.id,
      });
    });

    socket.on("webrtc-ice-candidate", ({ sessionId, candidate } = {}) => {
      if (!sessionId || socket.data.sessionId !== sessionId || !candidate) return;
      socket.to(getRoomName(sessionId)).emit("webrtc-ice-candidate", {
        candidate,
        senderId: user.id,
      });
    });

    socket.on("webrtc-hangup", ({ sessionId } = {}) => {
      if (!sessionId || socket.data.sessionId !== sessionId) return;
      socket.to(getRoomName(sessionId)).emit("webrtc-hangup", {
        senderId: user.id,
        role: user.role,
      });
    });

    socket.on("disconnect", (reason) => {
      console.log(`Socket disconnected: ${socket.id} (${reason})`);
      const now = Date.now();
      const recent = (messageRateMap.get(user.id) || []).filter(
        (ts) => now - ts < RATE_LIMIT_WINDOW_MS
      );
      if (recent.length === 0) {
        messageRateMap.delete(user.id);
      }
      if (!socket.data.replaced) {
        removeSocketFromSession(io, socket);
      }
      socket.data.supabase = null;
    });
  });
}
