const MOCK_ACTIVITY = [
  { id: "1", when: "Today, 9:41 PM", what: "Netflix re-login on living room TV", status: "Fixed in 3 min" },
  { id: "2", when: "Oct 12", what: "Prime Video logged out on phone", status: "Fixed in 5 min" },
  { id: "3", when: "Oct 3", what: "WhatsApp storage full", status: "Guided cleanup" },
];

export function ActivityScreen() {
  return (
    <div>
      <h2>Activity</h2>
      <p className="muted">Every rescue, logged. Repeat problems surface here first.</p>
      {MOCK_ACTIVITY.map((a) => (
        <div className="card" key={a.id}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <h3>{a.what}</h3>
              <div className="muted">{a.when}</div>
            </div>
            <span className="badge">{a.status}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
