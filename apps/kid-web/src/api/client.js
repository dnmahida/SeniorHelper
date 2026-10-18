const API_BASE_URL = import.meta.env.VITE_API_URL ?? "";
async function request(method, path, body) {
    const res = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok)
        throw new Error(`API ${res.status}: ${await res.text()}`);
    return res.json();
}
export const api = {
    health: () => request("GET", "/health"),
    listVault: () => request("GET", "/api/vault"),
    listSessions: () => request("GET", "/api/sessions"),
    createSession: (parentId) => request("POST", "/api/sessions", { parentId }),
};
