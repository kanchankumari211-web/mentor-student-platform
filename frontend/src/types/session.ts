import type { UserRole } from "./auth";

export type SessionStatus = "waiting" | "active" | "ended";

export interface SessionParticipant {
  id: string;
  full_name: string | null;
  role: UserRole;
}

export interface Session {
  id: string;
  title: string;
  invite_code: string;
  status: SessionStatus;
  mentor_id: string;
  student_id: string | null;
  created_at: string;
  ended_at: string | null;
  mentor: SessionParticipant | null;
  student: SessionParticipant | null;
  joinLink: string;
}
