import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
const MOCK_ACTIVITY = [
    { id: "1", when: "Today, 9:41 PM", what: "Netflix re-login on living room TV", status: "Fixed in 3 min" },
    { id: "2", when: "Oct 12", what: "Prime Video logged out on phone", status: "Fixed in 5 min" },
    { id: "3", when: "Oct 3", what: "WhatsApp storage full", status: "Guided cleanup" },
];
export function ActivityScreen() {
    return (_jsxs("div", { children: [_jsx("h2", { children: "Activity" }), _jsx("p", { className: "muted", children: "Every rescue, logged. Repeat problems surface here first." }), MOCK_ACTIVITY.map((a) => (_jsx("div", { className: "card", children: _jsxs("div", { className: "row", style: { justifyContent: "space-between" }, children: [_jsxs("div", { children: [_jsx("h3", { children: a.what }), _jsx("div", { className: "muted", children: a.when })] }), _jsx("span", { className: "badge", children: a.status })] }) }, a.id)))] }));
}
