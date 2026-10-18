import { useState } from "react";
import { VaultScreen } from "./screens/VaultScreen";
import { RescueScreen } from "./screens/RescueScreen";
import { ActivityScreen } from "./screens/ActivityScreen";
import "./styles.css";

type Tab = "vault" | "rescue" | "activity";

const TABS: { id: Tab; label: string }[] = [
  { id: "vault", label: "Vault" },
  { id: "rescue", label: "Rescue" },
  { id: "activity", label: "Activity" },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("rescue");

  return (
    <div className="app">
      <nav className="sidebar">
        <p className="logo">SeniorHelper</p>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`nav-btn${tab === t.id ? " active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main className="main">
        {tab === "vault" && <VaultScreen />}
        {tab === "rescue" && <RescueScreen />}
        {tab === "activity" && <ActivityScreen />}
      </main>
    </div>
  );
}
