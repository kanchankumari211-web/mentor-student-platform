import { createClient } from "@/lib/supabase/client";
import type { ChatMessage } from "@/types/chat";
import type { Session } from "@/types/session";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function getAccessToken(): Promise<string> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new ApiError("You must be logged in to perform this action.", 401);
  }

  return session.access_token;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getAccessToken();

  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(body.error || "Request failed.", res.status);
  }

  return body as T;
}

export async function fetchSessions(): Promise<Session[]> {
  const data = await request<{ sessions: Session[] }>("/api/sessions");
  return data.sessions;
}

export async function createSession(title?: string): Promise<Session> {
  const data = await request<{ session: Session }>("/api/sessions", {
    method: "POST",
    body: JSON.stringify({ title }),
  });
  return data.session;
}

export async function fetchSessionById(id: string): Promise<Session> {
  const data = await request<{ session: Session }>(`/api/sessions/${id}`);
  return data.session;
}

export async function joinSession(id: string): Promise<Session> {
  const data = await request<{ session: Session }>(`/api/sessions/${id}/join`, {
    method: "POST",
  });
  return data.session;
}

export async function endSession(id: string): Promise<Session> {
  const data = await request<{ session: Session }>(`/api/sessions/${id}/end`, {
    method: "POST",
  });
  return data.session;
}

export async function fetchSessionMessages(id: string): Promise<ChatMessage[]> {
  const data = await request<{ messages: ChatMessage[] }>(
    `/api/sessions/${id}/messages`
  );
  return data.messages;
}
