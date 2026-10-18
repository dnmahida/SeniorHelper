import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
    const [revealed, setRevealed] = useState(null);
    return (_jsxs("div", { children: [_jsx("h2", { children: "Family vault" }), _jsx("p", { className: "muted", children: "Your parents' logins, stored encrypted on the backend. Reveal one only inside an active help session." }), MOCK_VAULT.map((v) => (_jsxs("div", { className: "card", children: [_jsxs("div", { className: "row", style: { justifyContent: "space-between" }, children: [_jsxs("div", { children: [_jsx("h3", { children: v.service }), _jsxs("div", { className: "muted", children: [v.username, " \u00B7 last used ", v.lastUsed] })] }), _jsx("button", { className: "btn", onClick: () => setRevealed(revealed === v.id ? null : v.id), children: revealed === v.id ? "Hide" : "Reveal" })] }), revealed === v.id && (_jsx("p", { className: "muted", style: { marginTop: 12 }, children: "Password reveal is stubbed in the scaffold. The real flow asks the backend for a 60-second reveal token tied to the active session." }))] }, v.id)))] }));
}
