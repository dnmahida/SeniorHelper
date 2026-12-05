import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { VaultScreen } from "./screens/VaultScreen";
import { RescueScreen } from "./screens/RescueScreen";
import { ActivityScreen } from "./screens/ActivityScreen";
import "./styles.css";
const TABS = [
    { id: "vault", label: "Vault" },
    { id: "rescue", label: "Rescue" },
    { id: "activity", label: "Activity" },
];
export default function App() {
    const [tab, setTab] = useState("rescue");
    return (_jsxs("div", { className: "app", children: [_jsxs("nav", { className: "sidebar", children: [_jsx("p", { className: "logo", children: "SeniorHelper" }), TABS.map((t) => (_jsx("button", { className: `nav-btn${tab === t.id ? " active" : ""}`, onClick: () => setTab(t.id), children: t.label }, t.id)))] }), _jsxs("main", { className: "main", children: [tab === "vault" && _jsx(VaultScreen, {}), tab === "rescue" && _jsx(RescueScreen, {}), tab === "activity" && _jsx(ActivityScreen, {})] })] }));
}
