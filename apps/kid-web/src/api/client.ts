const API_BASE_URL = import.meta.env.VITE_API_URL ?? "";

type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

async function request<T>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

export type VaultEntry = {
  id: string;
  service: string;
  username: string;
  lastUsed: string;
};

export type HelpSession = {
  id: string;
  status: "waiting" | "active" | "done";
  parentName: string;
  startedAt: string;
};

export const api = {
  health: () => request<{ ok: boolean }>("GET", "/health"),
  listVault: () => request<VaultEntry[]>("GET", "/api/vault"),
  listSessions: () => request<HelpSession[]>("GET", "/api/sessions"),
  createSession: (parentId: string) =>
    request<HelpSession>("POST", "/api/sessions", { parentId }),
};
