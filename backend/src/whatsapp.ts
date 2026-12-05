// WhatsApp alerts via the Meta WhatsApp Business Cloud API — plain
// fetch, no new npm deps.
//
// Configuration (Azure app settings / env vars):
//   WHATSAPP_TOKEN            — a WhatsApp Business API access token
//                               (permanent token from a Meta developer app).
//   WHATSAPP_PHONE_NUMBER_ID  — the phone number ID of the WhatsApp
//                               Business number that sends the messages.
//
// Template: messages go out as a utility template named
// `seniorhelper_alert` with two body parameters — {{1}} = alert title,
// {{2}} = alert body. The user MUST create this template in the Meta
// dashboard (WhatsApp Manager → Message templates, category UTILITY)
// and wait for it to be APPROVED before any message can be sent —
// Meta rejects template messages for a template that does not exist
// or is not approved yet. No account, app, number, or template is
// created by this code.
//
// Behaviour: when either env var is unset the WhatsApp channel is
// simply skipped and logged — never an error, never a crash, never a
// blocked API response. A failed send (bad token, unapproved template,
// 4xx/5xx) is logged and swallowed the same way.
//
// Secrets: the token is sent ONLY in the Authorization header to
// graph.facebook.com. It is never logged, never returned by any
// endpoint, and never appears in an error message.
import type { AlertLogger } from "./alerts.js";

/** Template name the user must create + get approved in WhatsApp Manager.
    Body has two parameters: {{1}} title, {{2}} body. */
export const WHATSAPP_TEMPLATE_NAME = "seniorhelper_alert";

const GRAPH_API_VERSION = "v21.0";
const SEND_TIMEOUT_MS = 15_000;

/** Send one alert as a WhatsApp template message. Never throws. */
export async function sendAlertWhatsApp(
  to: string,
  title: string,
  body: string,
  log: AlertLogger,
): Promise<void> {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) {
    log.info(
      "[whatsapp] channel not configured (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID unset) — skipping",
    );
    return;
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "template",
          template: {
            name: WHATSAPP_TEMPLATE_NAME,
            language: { code: "en_US" },
            components: [
              {
                type: "body",
                parameters: [
                  { type: "text", text: title },
                  { type: "text", text: body },
                ],
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      // Meta's error body is a short JSON error (code + message, e.g.
      // "Invalid OAuth access token" / template-not-approved). Log the
      // message, truncated — it never contains the token.
      const detail = await res.text().catch(() => "");
      let message = "";
      try {
        const parsed = JSON.parse(detail) as { error?: { message?: unknown } };
        if (typeof parsed.error?.message === "string") message = parsed.error.message;
      } catch {
        // Non-JSON error body — ignore it, the status is enough.
      }
      log.warn(
        `[whatsapp] Graph API returned HTTP ${res.status} — alert not sent` +
          (message ? `: ${message.slice(0, 200)}` : ""),
      );
      return;
    }
    log.info("[whatsapp] alert sent");
  } catch (e) {
    log.warn(
      { err: e instanceof Error ? e.name : "unknown" },
      "[whatsapp] send failed (help loop unaffected)",
    );
  }
}
