// Email alerts via the Resend HTTP API — plain fetch, no new npm deps.
//
// Configuration (Azure app settings / env vars):
//   RESEND_API_KEY  — Resend API key. Create a FREE Resend account at
//                     https://resend.com, then an API key in the dashboard.
//                     No account or key is created by this code.
//   RESEND_FROM     — sender address, e.g. "SeniorHelper <alerts@yourdomain.com>".
//                     Resend only lets you send from a domain you have
//                     verified (or, for testing, from onboarding@resend.dev
//                     to the account owner's own address). Default below is
//                     the Resend test sender — the user MUST set a real
//                     verified sender before real alerts can go out.
//
// Behaviour: when RESEND_API_KEY is unset the email channel is simply
// skipped and logged — never an error, never a crash, never a blocked
// API response. A failed send (bad key, network error, 4xx/5xx) is
// logged and swallowed the same way: alerts are best-effort, the help
// loop itself never depends on them.
//
// Secrets: the API key is sent ONLY in the Authorization header to
// api.resend.com. It is never logged, never returned by any endpoint,
// and never appears in an error message.
import type { AlertLogger } from "./alerts.js";

const RESEND_API_URL = "https://api.resend.com/emails";

/** Test sender Resend ships with every account — only delivers to the
    account owner's own address. A real sender needs a verified domain. */
export const RESEND_FROM_DEFAULT = "onboarding@resend.dev";

const SEND_TIMEOUT_MS = 15_000;

/** Send one alert email. Never throws. */
export async function sendAlertEmail(
  to: string,
  subject: string,
  text: string,
  log: AlertLogger,
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM?.trim() || RESEND_FROM_DEFAULT;
  if (!apiKey) {
    log.info("[email] channel not configured (RESEND_API_KEY unset) — skipping");
    return;
  }
  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!res.ok) {
      // Resend's error body is a short JSON message ("Invalid API key",
      // "You can only send testing emails to your own email address", …).
      // Log the message, truncated — it never contains the key.
      const detail = await res.text().catch(() => "");
      let message = "";
      try {
        const parsed = JSON.parse(detail) as { message?: unknown };
        if (typeof parsed.message === "string") message = parsed.message;
      } catch {
        // Non-JSON error body — ignore it, the status is enough.
      }
      log.warn(
        `[email] Resend returned HTTP ${res.status} — alert not sent` +
          (message ? `: ${message.slice(0, 200)}` : ""),
      );
      return;
    }
    log.info("[email] alert sent");
  } catch (e) {
    // Network error / timeout / DNS — log the error name only. The
    // error object can carry the request URL but never the key.
    log.warn(
      { err: e instanceof Error ? e.name : "unknown" },
      "[email] send failed (help loop unaffected)",
    );
  }
}
