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

// In-memory store per active session:
// sessionId -> { code: string, language: string, onlineUsers: Map<userId, { userId, role, fullName, sockets: Set<string> }> }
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

function removeSocketFromSession(io, socket) {
  const sessionId = socket.data.sessionId;
  if (!sessionId) return;

  const state = sessionStates.get(sessionId);
  if (!state) return;

  const user = socket.data.user;
  const userId = user?.id;
  const entry = userId ? state.onlineUsers.get(userId) : null;
  let userWentOffline = false;

  if (entry) {
    entry.sockets.delete(socket.id);
    if (entry.sockets.size === 0) {
      state.onlineUsers.delete(userId);
      userWentOffline = true;
    }
  }

  const room = getRoomName(sessionId);
  socket.leave(room);
  socket.data.sessionId = null;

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
}

export function endSessionSockets(io, sessionId) {
  const room = getRoomName(sessionId);
  sessionStates.delete(sessionId);
  if (io) {
    io.to(room).emit("session-ended", { sessionId });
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
          .select("id, mentor_id, student_id, status, language, code_content")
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
          socket.emit("session-error", { message });
          if (typeof ack === "function") ack({ error: message });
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
            onlineUsers: new Map(),
          };
          sessionStates.set(sessionId, state);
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
        socket.join(room);
        socket.data.sessionId = sessionId;

        const existingUser = state.onlineUsers.get(user.id);
        let userNewlyJoined = false;
        if (existingUser) {
          existingUser.sockets.add(socket.id);
        } else {
          userNewlyJoined = true;
          state.onlineUsers.set(user.id, {
            userId: user.id,
            role: user.role,
            fullName: getDisplayName(user),
            sockets: new Set([socket.id]),
          });
        }

        const onlineUsers = getOnlineUsersList(state);

        // Send latest code, language, presence, and last 50 messages to the joining socket
        socket.emit("session-state", {
          code: state.code,
          language: state.language,
          onlineUsers,
          messages,
        });

        // Notify everyone in the room of updated presence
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

        // Verify participant membership and that session is not ended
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
      removeSocketFromSession(io, socket);
    });
  });
}
