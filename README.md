#**Live Demo:** (https://vercel.com/kanchan-projects1/mentor-student-platform)

---

#**Demo Video:** <https://drive.google.com/file/d/1rFx0wxrOs4eEzJtTA0zA10cmWvIM6RGV/view?usp=drive_link>

---

#**GitHub:** https://github.com/kanchankumari211-web/mentor-student-platform

---


**Backend API (Render):**(https://mentor-student-platform-b59q.onrender.com)

----


**Health Check:**(https://mentor-student-platform-b59q.onrender.com/health

---

# 1-on-1 Mentor–Student Platform

A web-based 1-on-1 live coding mentorship platform where a mentor and a student can meet in a private session room with a real-time shared code editor, integrated session chat, and peer-to-peer WebRTC video calling.

---

## Features

- **Role-Based Authentication:** Email/password signup and login via Supabase Auth with `mentor` and `student` roles stored in PostgreSQL (`profiles`) and protected routes via Next.js middleware.
- **Private 1-on-1 Session Management:** Mentors create sessions (`waiting` → `active` → `ended`) and share invite links (`/session/[id]`). Students join via link with atomic 2-participant enforcement and Row Level Security (RLS).
- **Real-Time Shared Code Editor:** Dark-themed Monaco Editor supporting JavaScript, TypeScript, Python, Java, C++, HTML, and CSS with throttled Socket.io last-write-wins sync, shared language selection, and cursor-preserving remote updates.
- **Session Chat:** Live room chat persisted in PostgreSQL (`messages`), loading the last 50 messages on join/refresh, with join/leave system notifications and per-user rate limiting (5 messages / 3 seconds).
- **1-on-1 WebRTC Video Call:** Peer-to-peer audio and video using `RTCPeerConnection` + Google STUN (`stun:stun.l.google.com:19302`) with mic/camera toggles, leave/rejoin controls, and automatic reconnection on refresh or network drop.
- **Edge-Case & Session Safety:** Reconnection banner with auto-rejoin, single-tab enforcement per user, configurable session duration (2h) and idle (10m) timeouts, and full media/socket cleanup on session end.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js 15 (App Router, TypeScript), Tailwind CSS v4, `@monaco-editor/react`, `socket.io-client` |
| **Backend** | Node.js, Express.js, Socket.io |
| **Database & Auth** | Supabase (PostgreSQL, Supabase Auth, Row Level Security) |
| **Real-Time Media** | WebRTC (`RTCPeerConnection`, `getUserMedia`, public STUN) |
| **Hosting** | Vercel (Frontend), Render (Backend) |

---

## Architecture

```
+-----------------------+         HTTPS (REST + JWT)         +-------------------------+
|   Next.js Frontend    | ---------------------------------> |  Express + Socket.io    |
|  (Vercel / Browser)   | <--------------------------------- |     Backend (Render)    |
|                       |    WebSocket (Socket.io + JWT)     |                         |
|  - Monaco Editor      |                                    |  - Per-request Supabase |
|  - Chat Panel         |                                    |    client (RLS enforced)|
|  - WebRTC Peer        |                                    |  - In-memory code state |
+-----------+-----------+                                    |  - Signaling relay only |
            |                                                +------------+------------+
            | P2P Media (SRTP via STUN)                                   |
            | Direct SDP/ICE between Mentor & Student                     | RLS Queries
            v                                                             v
+-----------------------+                                    +-------------------------+
|   Other Participant   |                                    |  Supabase (Auth + PG)   |
|  (Student / Mentor)   |                                    |  profiles/sessions/msgs |
+-----------------------+                                    +-------------------------+
```

### How Socket.io Signaling & WebRTC Work
1. **Authentication:** The browser authenticates with Supabase Auth and sends its access token in `Authorization: Bearer <token>` for REST requests and `socket.handshake.auth.token` for Socket.io. The backend verifies every token via `supabase.auth.getUser(token)` and runs all database queries through a per-request Supabase client scoped to that user's JWT so PostgreSQL RLS always applies.
2. **Room Join & State Sync:** On `join-session`, the backend verifies session membership and status, joins the socket to `session:<id>`, and emits `session-state` containing the latest in-memory editor code/language, online presence, and the last 50 persisted chat messages.
3. **WebRTC Signaling:** The backend acts strictly as a relay (`socket.to(room)`) for `webrtc-ready`, `webrtc-offer`, `webrtc-answer`, `webrtc-ice-candidate`, and `webrtc-hangup`. No audio or video passes through or is stored on the server. To prevent offer collisions, the mentor always creates the SDP offer once the student's media is ready, and both peers exchange ICE candidates via Google's public STUN server.

---

## Local Setup

### 1. Supabase Database & Auth

1. Create a project in [Supabase](https://supabase.com/).
2. Open **SQL Editor → New query** in the Supabase dashboard and run these three files **in order**:
   1. `supabase/schema.sql` — Creates `profiles`, `sessions`, and `messages` tables, the `on_auth_user_created` signup trigger, and base RLS policies.
   2. `supabase/migrations/002_session_management.sql` — Adds co-participant `profiles` `SELECT` RLS policy and the atomic `join_session(uuid)` RPC function.
   3. `supabase/migrations/003_authenticated_grants.sql` — Grants `USAGE` on schema `public`, `SELECT`/`INSERT`/`UPDATE` on `profiles`, `sessions`, and `messages`, and `EXECUTE` on `join_session(uuid)` to the `authenticated` role.
3. Copy your **Project URL** and **anon/publishable key** from **Project Settings**.

### 2. Environment Variables

#### Backend (`backend/.env` from `backend/.env.example`)

| Variable | Description |
| :--- | :--- |
| `PORT` | Port the Express/Socket.io server listens on (local: `5000`; Render injects this automatically) |
| `FRONTEND_URL` | Allowed frontend origin for CORS and generated session join links (no trailing slash) |
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_ANON_KEY` | Supabase public anon/publishable key |
| `SESSION_MAX_DURATION_MINUTES` | Auto-end session after this many total minutes (default: `120`) |
| `SESSION_IDLE_TIMEOUT_MINUTES` | Auto-end session after this many minutes with no participants online (default: `10`) |

#### Frontend (`frontend/.env.local` from `frontend/.env.example`)

| Variable | Description |
| :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase public anon/publishable key |
| `NEXT_PUBLIC_BACKEND_URL` | Express/Socket.io backend URL (no trailing slash) |

### 3. Run Locally

```bash
# Terminal 1 - Backend
cd backend
cp .env.example .env
npm install
npm run dev

# Terminal 2 - Frontend
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Screenshots

> Add screenshots of your deployed app here before presenting or submitting:

- **Landing & Auth:** <img width="1345" height="687" alt="landing png " src="https://github.com/user-attachments/assets/89de7bf5-8bca-497e-bd69-484fb23bb9f6" />

- **Mentor / Student Dashboard:** <img width="1336" height="693" alt="dashboard png" src="https://github.com/user-attachments/assets/f50c19b2-3485-436f-ab80-82c2316a573a" />
  
- **Live Session (Video + Editor + Chat):** <img width="1333" height="684" alt="editor png" src="https://github.com/user-attachments/assets/0fb5b32e-6c54-467d-8ba3-a180d6cb2f17" />
<img width="1335" height="695" alt="session-room png" src="https://github.com/user-attachments/assets/1830b551-7f3b-46e0-af18-e9df999395c6" />


---

## Known Limitations

- **STUN-only WebRTC (No TURN server):** Uses `stun:stun.l.google.com:19302` for ICE traversal. Direct P2P connections work on most home/office networks, but strict symmetric NATs or corporate firewalls may block video/audio without a TURN relay.
- **In-memory Editor State:** Active code and language selection are held in backend memory (`sessionStates`) for low-latency last-write-wins sync. Restarting or sleeping the backend clears unsaved in-memory editor text.
- **Render Free Tier Cold Starts:** Free Render web services spin down after inactivity; the first request after idle may take 30–50 seconds while the server wakes up.
- **MVP Scope Exclusions:** No CRDT/OT merging, no group calls, no screen sharing, no session recording, and no code execution sandbox.

---

## Roadmap Status

- [x] **Day 1–2:** Folder structure, `.gitignore`, `.env.example`, initial `README.md`, PostgreSQL schema & RLS
- [x] **Day 2–3:** Supabase Auth (`mentor`/`student` roles), Next.js middleware route protection, Socket.io JWT verification
- [x] **Day 3–5:** Session management (`POST /api/sessions`, `join`, `end`, `GET` routes, dashboard & session UI)
- [x] **Day 5–7:** Shared Monaco code editor with language sync and throttled Socket.io updates
- [x] **Day 8–9:** Session chat with DB persistence, last-50 history, system messages, and rate limiting
- [x] **Day 9–11:** 1-on-1 WebRTC video call with STUN, mic/camera toggles, and leave/rejoin
- [x] **Day 11–12:** Integration, responsive layout, reconnection, single-tab guard, and session timeouts
- [ ] **Day 13–14:** Production deployment (Render + Vercel + Supabase domain setup) & demo video
