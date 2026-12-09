import crypto from "node:crypto";
import express from "express";
import { env } from "../config/env.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { endSessionSockets } from "../socket/sessionHandlers.js";

const router = express.Router();

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SESSION_SELECT = `
  id,
  title,
  invite_code,
  status,
  mentor_id,
  student_id,
  created_at,
  ended_at,
  mentor:profiles!sessions_mentor_id_fkey(id, full_name, role),
  student:profiles!sessions_student_id_fkey(id, full_name, role)
`;

function formatSession(session) {
  return {
    ...session,
    joinLink: `${env.frontendUrl}/session/${session.id}`,
  };
}

function isValidUuid(id) {
  return UUID_REGEX.test(id);
}

const MAX_DURATION_MS = env.sessionMaxDurationMinutes * 60 * 1000;

async function expireSessionIfTimedOut(req, session) {
  if (!session || session.status === "ended") return session;

  const elapsed = Date.now() - new Date(session.created_at).getTime();
  if (elapsed < MAX_DURATION_MS) return session;

  const { data: ended } = await req.supabase
    .from("sessions")
    .update({ status: "ended", ended_at: new Date().toISOString() })
    .eq("id", session.id)
    .neq("status", "ended")
    .select(SESSION_SELECT)
    .maybeSingle();

  endSessionSockets(
    req.app.locals.io,
    session.id,
    `Session timed out after reaching the ${env.sessionMaxDurationMinutes}-minute limit.`
  );

  return ended || { ...session, status: "ended" };
}

router.use(requireAuth);

// POST /api/sessions - mentor creates a session
router.post("/", async (req, res) => {
  if (req.profile.role !== "mentor") {
    return res
      .status(403)
      .json({ error: "Only mentors can create sessions." });
  }

  const rawTitle =
    typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const title = rawTitle || "1-on-1 Mentorship Session";
  const inviteCode = crypto.randomBytes(6).toString("hex");

  const { data, error } = await req.supabase
    .from("sessions")
    .insert({
      mentor_id: req.user.id,
      title,
      invite_code: inviteCode,
      status: "waiting",
    })
    .select(SESSION_SELECT)
    .single();

  if (error || !data) {
    return res.status(500).json({
      error: error?.message || "Failed to create session.",
    });
  }

  return res.status(201).json({ session: formatSession(data) });
});

// GET /api/sessions - list logged-in user's sessions
router.get("/", async (req, res) => {
  const { data, error } = await req.supabase
    .from("sessions")
    .select(SESSION_SELECT)
    .or(`mentor_id.eq.${req.user.id},student_id.eq.${req.user.id}`)
    .order("created_at", { ascending: false });

  if (error) {
    return res.status(500).json({
      error: error.message || "Failed to load sessions.",
    });
  }

  const sessions = await Promise.all(
    (data || []).map((s) => expireSessionIfTimedOut(req, s))
  );

  return res.json({ sessions: sessions.map(formatSession) });
});

// GET /api/sessions/:id - session details for participants only
router.get("/:id", async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: "Invalid session ID." });
  }

  const { data, error } = await req.supabase
    .from("sessions")
    .select(SESSION_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  if (!data) {
    return res.status(404).json({
      error: "Session not found or you are not a participant.",
    });
  }

  const verifiedSession = await expireSessionIfTimedOut(req, data);
  return res.json({ session: formatSession(verifiedSession) });
});

// GET /api/sessions/:id/messages - last 50 messages for session participants
router.get("/:id/messages", async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: "Invalid session ID." });
  }

  const { data: session, error: sessionError } = await req.supabase
    .from("sessions")
    .select("id")
    .eq("id", id)
    .maybeSingle();

  if (sessionError) {
    return res.status(500).json({ error: sessionError.message });
  }

  if (!session) {
    return res.status(404).json({
      error: "Session not found or you are not a participant.",
    });
  }

  const { data: rows, error } = await req.supabase
    .from("messages")
    .select(
      "id, sender_id, content, is_system, created_at, sender:profiles!messages_sender_id_fkey(full_name, email, role)"
    )
    .eq("session_id", id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const messages = (rows || []).reverse().map((row) => ({
    id: row.id,
    sender_id: row.sender_id,
    sender_name:
      row.sender?.full_name || row.sender?.email || row.sender?.role || "User",
    content: row.content,
    created_at: row.created_at,
    is_system: Boolean(row.is_system),
  }));

  return res.json({ messages });
});

// POST /api/sessions/:id/join - student joins via link (max 2 participants)
router.post("/:id/join", async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: "Invalid session ID." });
  }

  if (req.profile.role !== "student") {
    return res.status(403).json({
      error: "Only students can join a session via invite link.",
    });
  }

  const { error: rpcError } = await req.supabase.rpc("join_session", {
    p_session_id: id,
  });

  if (rpcError) {
    const code = rpcError.message || "";
    if (code.includes("SESSION_NOT_FOUND")) {
      return res.status(404).json({ error: "Session not found." });
    }
    if (code.includes("SESSION_ENDED")) {
      return res.status(400).json({ error: "This session has already ended." });
    }
    if (code.includes("SESSION_FULL")) {
      return res.status(409).json({
        error: "This session is already full (max 2 participants).",
      });
    }
    if (code.includes("WRONG_ROLE")) {
      return res.status(403).json({
        error: "Only students can join a session via invite link.",
      });
    }
    return res.status(500).json({
      error: rpcError.message || "Failed to join session.",
    });
  }

  const { data: session, error: fetchError } = await req.supabase
    .from("sessions")
    .select(SESSION_SELECT)
    .eq("id", id)
    .single();

  if (fetchError || !session) {
    return res.status(500).json({
      error: fetchError?.message || "Joined session, but failed to load details.",
    });
  }

  const verifiedSession = await expireSessionIfTimedOut(req, session);
  if (verifiedSession.status === "ended") {
    return res.status(400).json({
      error: "This session has timed out and ended.",
    });
  }

  return res.json({ session: formatSession(verifiedSession) });
});

// POST /api/sessions/:id/end - only the mentor who created it can end it
router.post("/:id/end", async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: "Invalid session ID." });
  }

  const { data: existing, error: findError } = await req.supabase
    .from("sessions")
    .select("id, mentor_id, status")
    .eq("id", id)
    .maybeSingle();

  if (findError) {
    return res.status(500).json({ error: findError.message });
  }

  if (!existing) {
    return res.status(404).json({
      error: "Session not found or you are not authorized to end it.",
    });
  }

  if (existing.mentor_id !== req.user.id) {
    return res.status(403).json({
      error: "Only the mentor who created this session can end it.",
    });
  }

  if (existing.status === "ended") {
    return res.status(400).json({ error: "This session has already ended." });
  }

  const { data: updated, error: updateError } = await req.supabase
    .from("sessions")
    .update({
      status: "ended",
      ended_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(SESSION_SELECT)
    .single();

  if (updateError || !updated) {
    return res.status(500).json({
      error: updateError?.message || "Failed to end session.",
    });
  }

  endSessionSockets(req.app.locals.io, id);

  return res.json({ session: formatSession(updated) });
});

export default router;
