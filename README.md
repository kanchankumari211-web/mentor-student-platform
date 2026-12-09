# 1-on-1 Mentor–Student Platform

A real-time 1-on-1 mentorship web platform where a mentor and a student can join a private session, video call via WebRTC, chat via messages, and collaboratively edit code in a shared editor.

## Tech Stack

- **Frontend:** Next.js (App Router, TypeScript), Tailwind CSS, Monaco Editor (upcoming)
- **Backend:** Node.js, Express.js, Socket.io, WebRTC (upcoming)
- **Database & Auth:** Supabase (PostgreSQL + Auth + Row Level Security)

## Project Structure

```
├── frontend/          # Next.js TypeScript + Tailwind CSS app
├── backend/           # Node.js + Express + Socket.io server
├── supabase/          # PostgreSQL schema and RLS policies
└── documentation/     # Project roadmap and docs
```

## Setup (Day 1–3 Foundation)

### 1. Supabase Database & Auth

1. Create a project in [Supabase](https://supabase.com/).
2. Open **SQL Editor** in the Supabase dashboard and run:
   - `supabase/schema.sql`
   - `supabase/migrations/002_session_management.sql`
   - `supabase/migrations/003_authenticated_grants.sql` (grants `USAGE` on `public`, `SELECT`/`INSERT`/`UPDATE` on `profiles`, `sessions`, `messages`, and `EXECUTE` on `join_session` to the `authenticated` role)
3. Copy your project URL, anon key, and JWT secret from **Project Settings**.

### 2. Backend (`/backend`)

```bash
cd backend
cp .env.example .env
# Fill in SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_JWT_SECRET (if HS256)
npm install
npm run dev
```

### 3. Frontend (`/frontend`)

```bash
cd frontend
cp .env.example .env.local
# Fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
npm install
npm run dev
```

## Current Status

- [x] Day 1–2: Folder structure, `.gitignore`, `.env.example`, initial `README.md`, DB schema & RLS
- [x] Day 2–3: Supabase Auth (signup/login with `mentor`/`student` roles), Next.js middleware route protection, Socket.io JWT verification
- [ ] Day 3–5: Session management (create/join/end sessions)
- [ ] Day 5–7: Shared Monaco code editor
- [ ] Week 2: Chat system, WebRTC 1-on-1 video call, integration, deployment
