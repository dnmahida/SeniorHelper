import { useState } from "react";

// TODO: replace with api.listVault() once the backend vault lands.
// Passwords are never stored here. The backend holds them encrypted and
// issues short-lived, per-session reveal tokens to this console.
const MOCK_VAULT = [
  { id: "1", service: "Netflix", username: "family@example.com", lastUsed: "2 days ago" },
  { id: "2", service: "Amazon Prime", username: "family@example.com", lastUsed: "1 week ago" },
  { id: "3", service: "Hotstar", username: "+91 98XXX XXXXX", lastUsed: "3 weeks ago" },
];

export function VaultScreen() {
  const [revealed, setRevealed] = useState<string | null>(null);

  return (
    <div>
      <h2>Family vault</h2>
      <p className="muted">
        Your parents' logins, stored encrypted on the backend. Reveal one only
        inside an active help session.
      </p>
      {MOCK_VAULT.map((v) => (
        <div className="card" key={v.id}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <h3>{v.service}</h3>
              <div className="muted">{v.username} · last used {v.lastUsed}</div>
            </div>
            <button
              className="btn"
              onClick={() => setRevealed(revealed === v.id ? null : v.id)}
            >
              {revealed === v.id ? "Hide" : "Reveal"}
            </button>
          </div>
          {revealed === v.id && (
            <p className="muted" style={{ marginTop: 12 }}>
              Password reveal is stubbed in the scaffold. The real flow asks the
              backend for a 60-second reveal token tied to the active session.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
