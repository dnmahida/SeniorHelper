// Alert dispatcher — one entry point for every help-loop alert.
//
// Every session event (HELP pressed, accepted, resolved) calls
// dispatchAlert(familyId, role, event, title, body, data). The
// dispatcher reads that family's per-role settings (see FamilySettings
// in index.ts) and sends on each ENABLED channel:
//
//   push     — the existing Expo push path (notifyFamily in index.ts),
//              unchanged: tokens are looked up per family + role.
//   email    — Resend, via sendAlertEmail (src/email.ts). Needs
//              RESEND_API_KEY and an emailAddress on the settings row.
//   whatsapp — Meta WhatsApp Cloud API, via sendAlertWhatsApp
//              (src/whatsapp.ts). Needs WHATSAPP_TOKEN +
//              WHATSAPP_PHONE_NUMBER_ID and a whatsappNumber on the
//              settings row.
//
// Channels are independent: each send is fire-and-forget, a failure in
// one channel never blocks the others or the API response, and the
// dispatcher itself never throws. A channel that is disabled, has no
// contact on file, or whose provider is not configured is skipped and
// logged — never an error.
//
// Settings rows that do not exist yet (family linked before settings
// existed) fall back to the defaults: notifications on, push on,
// WhatsApp/email off. The master `notificationsEnabled` switch gates
// ALL channels — turning it off silences every alert for that role.
import { sendAlertEmail } from "./email.js";
import { sendAlertWhatsApp } from "./whatsapp.js";

export type AlertRole = "parent" | "child";

export type AlertChannels = { push: boolean; whatsapp: boolean; email: boolean };

/** The slice of a settings row the dispatcher reads. */
export type AlertSettings = {
  notificationsEnabled: boolean;
  alertChannels: AlertChannels;
  emailAddress?: string;
  whatsappNumber?: string;
};

/** Minimal logger shape — Fastify's logger satisfies this. */
export type AlertLogger = {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
};

export type AlertDispatcherDeps = {
  /** Per-role settings for a family, or undefined when never saved. */
  getSettings: (familyId: string, role: AlertRole) => AlertSettings | undefined;
  /** The existing Expo push path (notifyFamily). Never throws. */
  sendPush: (
    familyId: string,
    role: AlertRole,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ) => Promise<void>;
  log: AlertLogger;
};

export const DEFAULT_ALERT_CHANNELS: AlertChannels = {
  push: true,
  whatsapp: false,
  email: false,
};

/** Whether each alert provider is configured on this server. No secrets
    in the result — only booleans. Push needs no server key (Expo's push
    API is keyless), so it is always true; the phone still needs the EAS
    build + push permission for a push to actually arrive. */
export function getAlertsStatus(): { email: boolean; whatsapp: boolean; push: boolean } {
  return {
    email: Boolean(process.env.RESEND_API_KEY?.trim()),
    whatsapp: Boolean(
      process.env.WHATSAPP_TOKEN?.trim() &&
        process.env.WHATSAPP_PHONE_NUMBER_ID?.trim(),
    ),
    push: true,
  };
}

/** Build the dispatcher from its dependencies (settings lookup + push
    sender + logger). The returned function never throws. */
export function createDispatcher(deps: AlertDispatcherDeps) {
  return async function dispatchAlert(
    familyId: string,
    role: AlertRole,
    event: string,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ): Promise<void> {
    try {
      const settings = deps.getSettings(familyId, role);
      const channels = settings?.alertChannels ?? DEFAULT_ALERT_CHANNELS;
      if (settings && !settings.notificationsEnabled) {
        deps.log.info(`[alerts] ${event} to ${role}: notifications off — skipping all channels`);
        return;
      }
      const jobs: Promise<void>[] = [];
      if (channels.push) {
        jobs.push(deps.sendPush(familyId, role, title, body, data));
      }
      if (channels.email) {
        if (!settings?.emailAddress) {
          deps.log.info(`[alerts] ${event} to ${role}: email on but no email address on file — skipping`);
        } else {
          jobs.push(sendAlertEmail(settings.emailAddress, title, body, deps.log));
        }
      }
      if (channels.whatsapp) {
        if (!settings?.whatsappNumber) {
          deps.log.info(`[alerts] ${event} to ${role}: whatsapp on but no WhatsApp number on file — skipping`);
        } else {
          jobs.push(sendAlertWhatsApp(settings.whatsappNumber, title, body, deps.log));
        }
      }
      if (jobs.length === 0) {
        deps.log.info(`[alerts] ${event} to ${role}: no alert channels enabled — skipping`);
        return;
      }
      // Channels run in parallel; each sender swallows its own errors,
      // and allSettled means one channel can never block another.
      await Promise.allSettled(jobs);
    } catch (e) {
      // The dispatcher must never break the session flow that called it.
      deps.log.warn(
        { err: e instanceof Error ? e.name : "unknown" },
        "[alerts] dispatch failed (session flow unaffected)",
      );
    }
  };
}
