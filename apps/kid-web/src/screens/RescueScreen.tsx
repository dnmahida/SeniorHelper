import { useState } from "react";

export function RescueScreen() {
  const [tvCode, setTvCode] = useState("");
  const [otp, setOtp] = useState("");

  return (
    <div>
      <h2>Rescue console</h2>
      <p className="muted">
        They called for help. Fix the login here while you talk to them.
      </p>

      <div className="grid">
        <div className="card">
          <h3>TV activation code</h3>
          <p className="muted">
            Ask them to read the code on the TV (or point their camera at it).
            Type it here, then complete the login in a new tab.
          </p>
          <input
            placeholder="e.g. A1B2-C3D4"
            value={tvCode}
            onChange={(e) => setTvCode(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <div className="row">
            <button className="btn" disabled={tvCode.trim().length < 4}>
              Open Netflix TV login
            </button>
            <button className="btn" disabled={tvCode.trim().length < 4}>
              Open Prime TV login
            </button>
          </div>
          {tvCode.trim().length >= 4 && (
            <div className="code-display" style={{ marginTop: 16 }}>
              {tvCode.toUpperCase()}
            </div>
          )}
        </div>

        <div className="card">
          <h3>OTP relay</h3>
          <p className="muted">
            The code landed on their phone. Have them read the 6 digits aloud,
            type them here, and finish the login yourself.
          </p>
          <input
            placeholder="6-digit code"
            value={otp}
            maxLength={6}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
          />
          {otp.length === 6 && (
            <div className="code-display" style={{ marginTop: 16 }}>
              {otp}
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <span className="badge live">Session mock</span>
        <h3 style={{ marginTop: 8 }}>Screen share</h3>
        <p className="muted">
          TODO: embed the Daily.co call here. On iOS the parent's share is
          view-only; on Android you get the same view. Talk them through the
          fix while watching.
        </p>
      </div>
    </div>
  );
}
