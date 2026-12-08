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

// In-memory store per active session:
// sessionId -> { code: string, language: string, onlineUsers: Map<userId, { userId, role, fullName, sockets: Set<string> }> }
const sessionStates = new Map();

function getRoomName(sessionId) {
  return `session:${sessionId}`;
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

  const userId = socket.data.user?.id;
  const entry = userId ? state.onlineUsers.get(userId) : null;
  if (entry) {
    entry.sockets.delete(socket.id);
    if (entry.sockets.size === 0) {
      state.onlineUsers.delete(userId);
    }
  }

  socket.leave(getRoomName(sessionId));
  socket.data.sessionId = null;

  io.to(getRoomName(sessionId)).emit("presence-update", {
    onlineUsers: getOnlineUsersList(state),
  });
}

export function endSessionSockets(io, sessionId) {
  const room = getRoomName(sessionId);
  if (io) {
    io.to(room).emit("session-ended", { sessionId });
    setTimeout(() => {
      io.in(room).disconnectSockets(true);
    }, 50);
  }
  sessionStates.delete(sessionId);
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

        // Leave previous room if socket switched sessions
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

        const room = getRoomName(sessionId);
        socket.join(room);
        socket.data.sessionId = sessionId;

        const existingUser = state.onlineUsers.get(user.id);
        if (existingUser) {
          existingUser.sockets.add(socket.id);
        } else {
          state.onlineUsers.set(user.id, {
            userId: user.id,
            role: user.role,
            fullName: user.full_name || user.email || user.role,
            sockets: new Set([socket.id]),
          });
        }

        const onlineUsers = getOnlineUsersList(state);

        // Send latest code, language, and presence to the joining socket
        socket.emit("session-state", {
          code: state.code,
          language: state.language,
          onlineUsers,
        });

        // Notify everyone in the room of updated presence
        io.to(room).emit("presence-update", { onlineUsers });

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

    socket.on("disconnect", (reason) => {
      console.log(`Socket disconnected: ${socket.id} (${reason})`);
      removeSocketFromSession(io, socket);
    });
  });
}
