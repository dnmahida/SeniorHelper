import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get("/health", async () => ({ ok: true }));

// ---------------------------------------------------------------------------
// Vault (stubbed)
// The real implementation stores entries encrypted with VAULT_ENCRYPTION_KEY
// (AES-256-GCM) in Postgres, and issues short-lived reveal tokens that are
// only valid inside an active help session.
// ---------------------------------------------------------------------------
app.get("/api/vault", async () => {
  return [
    { id: "1", service: "Netflix", username: "family@example.com", lastUsed: "2 days ago" },
    { id: "2", service: "Amazon Prime", username: "family@example.com", lastUsed: "1 week ago" },
    { id: "3", service: "Hotstar", username: "+91 98XXX XXXXX", lastUsed: "3 weeks ago" },
  ];
});

// ---------------------------------------------------------------------------
// Help sessions (stubbed)
// POST /api/sessions creates a Daily.co room and returns its URL. The parent
// app joins from the phone; the kid joins from the web console.
// ---------------------------------------------------------------------------
type Session = {
  id: string;
  status: "waiting" | "active" | "done";
  parentName: string;
  startedAt: string;
};

const sessions: Session[] = [];

app.get("/api/sessions", async () => sessions);

app.post<{ Body: { parentId: string } }>("/api/sessions", async (req) => {
  // TODO: call Daily.co POST https://api.daily.co/v1/rooms with DAILY_API_KEY,
  // store the room URL, and push-notify the kid.
  const session: Session = {
    id: `sess_${Date.now()}`,
    status: "waiting",
    parentName: req.body.parentId,
    startedAt: new Date().toISOString(),
  };
  sessions.unshift(session);
  return session;
});

// ---------------------------------------------------------------------------
const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });
