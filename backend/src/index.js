import http from "node:http";
import cors from "cors";
import express from "express";
import { Server } from "socket.io";
import { env } from "./config/env.js";
import { socketAuth } from "./middleware/socketAuth.js";
import sessionsRouter from "./routes/sessions.js";
import { registerSessionHandlers } from "./socket/sessionHandlers.js";

const app = express();
app.use(cors({ origin: env.frontendUrl, credentials: true }));
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/sessions", sessionsRouter);

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: env.frontendUrl,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

app.locals.io = io;
io.use(socketAuth);
registerSessionHandlers(io);

server.listen(env.port, () => {
  console.log(`Backend server listening on http://localhost:${env.port}`);
});
