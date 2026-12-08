# Project Roadmap: 1-on-1 Mentor–Student Platform

## Project Goal

Build a web-based 1-on-1 mentorship platform where a mentor and a student can:

- Join a private session
- Video call in real time
- Chat via messages
- Collaboratively edit code in a shared editor

---

## Tech Stack

### Frontend
- Next.js (React + TypeScript)
- Tailwind CSS
- Monaco Editor (VS Code editor). Another code editor can also be used.
- shadcn/ui (optional)

### Backend
- Node.js
- Express.js (or NestJS if advanced)
- Socket.io (real-time sync)
- WebRTC (video and audio)

### Database
- PostgreSQL
- Supabase (auth + DB + storage)

### Infra and DevOps
- Vercel (frontend)
- Railway / Render (backend)
- STUN servers (free public ones)

---

## 2-Week Roadmap (Fast-Track MVP)

## Week 1: Foundation + Core Backend + Editor

**Goal:** Get authentication, sessions and the real-time editor working.

### Day 1–2: Planning and Setup

**Tasks**
- Finalize MVP scope (keep it minimal)
- Design architecture (Frontend + Backend + DB + Sockets)
- Create:
  - ER diagram
  - Basic architecture diagram
- Setup:
  - Next.js + Tailwind
  - Express backend
  - Git repo + branching

**Deliverables**
- README (initial)
- Architecture + DB design ready

### Day 2–3: Authentication and Roles

**Features**
- Signup / Login
- Mentor / Student roles
- Protected routes

**Tasks**
- Setup Supabase Auth
- Store user roles
- Middleware for route protection
- JWT setup for sockets

**Output**
- User can login and role is identified

### Day 3–5: Session Management

**Features**
- Create session (Mentor)
- Join session via link (Student)
- Start / End session
- Active session tracking

**Tasks**
- Design sessions table
- Create REST APIs:
  - create session
  - join session
  - end session
- Authorization checks

**Output**
- Mentor creates session, Student joins via link

### Day 5–7: Shared Code Editor (CORE)

**Features**
- Monaco Editor
- Language selection
- Real-time sync (1-on-1 only)

**Tasks**
- Integrate Monaco
- Setup Socket.io
- Implement:
  - Code sync
  - Cursor sync (optional)
- Add throttling (important)

**Strategy**
- Use last-write-wins
- Keep it simple (no OT/CRDT)

**Output**
- Real-time collaborative editor working

---

## Week 2: Communication + Video + Finalization

**Goal:** Add chat, video, polish and deploy.

### Day 8–9: Chat System

**Features**
- Session-based chat
- Messages with timestamps
- Basic system messages

**Tasks**
- Socket chat events
- Store messages in DB
- UI chat panel

**Output**
- Working chat inside session

### Day 9–11: Video Call (WebRTC)

**Features**
- 1-on-1 video call
- Mic/camera toggle

**Tasks**
- Setup WebRTC peer connection
- Exchange:
  - SDP
  - ICE candidates
- Use Socket.io for signaling

**Scope Control (IMPORTANT)**
- No recording
- No group calls
- No screen sharing

**Output**
- Basic video call working

### Day 11–12: Integration

**Tasks**
- Combine: Editor + Chat + Video
- Handle:
  - Disconnects
  - Reconnect logic
  - Session cleanup

**Edge Cases**
- User refresh
- User leaves mid-session
- Session timeout

**Output**
- Full flow working smoothly

### Day 13–14: Deployment and Polish

**Tasks**
- Deploy frontend (Vercel)
- Deploy backend (Railway / Render)
- Setup env variables
- UI polish (loading, errors)

**Final Deliverables**
- Live URL
- GitHub repo
- README (important)
- Demo video (VERY IMPORTANT)

---

## Final MVP Features (What You Can Claim)

> "Built a real-time 1-on-1 mentoring platform with authentication, session-based collaboration, live code editor using sockets, integrated chat system, and WebRTC-based video calling."

---

## Pro Tips (Very Important)

- Focus on working product over perfect product
- Avoid over-engineering (no CRDT, no scaling claims)
- Keep UI clean but simple
- Demo video matters more than code sometimes

---

## Database Tables (Minimum)

- `users`
- `profiles`
- `sessions`
- `messages`
- `code_snapshots` (optional)

---

## Bonus Features (Only If Time Left)

- Session recordings (advanced, skip)
- Code execution sandbox (risky)
- AI code suggestions (risky)

---

## How to Present This Project

### Resume Description

Built a 1-on-1 mentorship web platform with real-time collaborative code editing, video conferencing using WebRTC, and chat using Socket.io. Designed for mentor–student live coding sessions.
