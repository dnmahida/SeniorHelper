// Push notifications (Expo Push) — registration side.
//
// How it works:
//   1. On a real phone, ask the user for notification permission (once).
//   2. Get the Expo push token (unique per device + app install).
//   3. Send it to the backend with the family token, tagged with this
//      device's role ("parent" or "child"). The backend stores it per
//      family and pushes to the CHILD tokens when the parent presses HELP,
//      and to the PARENT tokens when the child accepts / resolves.
//
// Web: push is a no-op — getExpoPushTokenAsync is not supported on web, so
// every function here returns null immediately on web and the app keeps
// working on its 5-second polling alone. Denied permission is the same:
// registration is skipped silently, nothing crashes, nothing blocks.
//
// Project ID: getExpoPushTokenAsync needs the EAS projectId. It comes from
// app.json -> extra.eas.projectId, which `eas init` writes after the user
// creates a free Expo account. Until then the placeholder below is used
// and registration is skipped with a warning — the app still works.
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { api, getFamilyToken } from "./api/client";

const STORED_TOKEN_KEY = "seniorhelper.expoPushToken.v1";

// TODO(eas): replaced by `eas init` (writes extra.eas.projectId in app.json).
// Do NOT invent a projectId — without a real one, push registration is
// skipped and the app falls back to polling.
const EAS_PROJECT_ID_PLACEHOLDER = "PASTE_YOUR_EAS_PROJECT_ID_HERE";

export type PushRole = "parent" | "child";

function getProjectId(): string | null {
  const fromConfig =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
      ?.projectId ?? undefined;
  const projectId = fromConfig ?? EAS_PROJECT_ID_PLACEHOLDER;
  if (!projectId || projectId === EAS_PROJECT_ID_PLACEHOLDER) {
    console.warn(
      "[push] No EAS projectId yet (run `eas init` after creating a free Expo account). " +
        "Push registration skipped; the app keeps working on polling.",
    );
    return null;
  }
  return projectId;
}

/**
 * One-time notification handler for foreground notifications: show the
 * alert, play the sound, and set the badge. Safe on web (guarded).
 */
export function initPushHandler(): void {
  if (Platform.OS === "web") return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

async function loadStoredToken(): Promise<string | null> {
  try {
    return (await AsyncStorage.getItem(STORED_TOKEN_KEY)) || null;
  } catch {
    return null;
  }
}

async function saveStoredToken(token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(STORED_TOKEN_KEY, token);
  } catch {
    // Best effort.
  }
}

/**
 * Register this device for push and send the token to the backend.
 * Returns the Expo push token, or null when push is unavailable
 * (web, simulator, no projectId, permission denied, or any error).
 * Never throws.
 */
export async function registerForPush(role: PushRole): Promise<string | null> {
  if (Platform.OS === "web") return null;
  if (!Device.isDevice) {
    console.warn("[push] Push tokens need a real device, not a simulator.");
    return null;
  }
  const projectId = getProjectId();
  if (!projectId) return null;
  if (!getFamilyToken()) return null; // not linked yet — nothing to register against

  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      console.warn("[push] Notification permission not granted — polling only.");
      return null;
    }

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("help", {
        name: "Help requests",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#475569",
      });
    }

    const expoToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await saveStoredToken(expoToken);
    await api.registerPushToken(expoToken, role);
    return expoToken;
  } catch (e) {
    console.warn("[push] Registration failed, continuing on polling.", e);
    return null;
  }
}

/**
 * Make sure the backend has this device's current push token.
 * Call on app start (when linked) and whenever the family token or the
 * device's role changes. Two parts:
 *   1. Re-send the stored token — the backend stores tokens in memory,
 *      so a backend restart wipes them and this self-heals on the next
 *      app launch.
 *   2. If notification permission is already granted, re-fetch the Expo
 *      token and, if the OS rotated it, save + send the new one.
 * Never prompts for permission on its own and never throws.
 */
export async function syncPushToken(role: PushRole): Promise<void> {
  if (Platform.OS === "web") return;
  if (!getFamilyToken()) return;
  try {
    const stored = await loadStoredToken();
    if (stored) {
      await api.registerPushToken(stored, role);
    } else {
      // First time: full registration (asks permission once).
      await registerForPush(role);
      return;
    }
    // Token rotation check (no permission prompt here — only when granted).
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") return;
    const projectId = getProjectId();
    if (!projectId) return;
    const current = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    if (current && current !== stored) {
      await saveStoredToken(current);
      await api.registerPushToken(current, role);
    }
  } catch {
    // Push is best-effort; polling keeps the app working.
  }
}

// NOTE: expo-notifications' addPushTokenListener receives the *native*
// device token (FCM/APNs), not the Expo push token — and the docs warn
// against calling getDevicePushTokenAsync inside it (infinite loop). So
// there is intentionally no listener here: token rotation is picked up
// by syncPushToken on every app launch instead.

/**
 * Remove this device's push token from the backend and local storage.
 * Call BEFORE clearing the family token (the DELETE needs auth).
 * Best-effort; never throws.
 */
export async function unregisterPush(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const stored = await loadStoredToken();
    if (stored && getFamilyToken()) {
      await api.deletePushToken(stored);
    }
  } catch {
    // Best effort.
  } finally {
    try {
      await AsyncStorage.removeItem(STORED_TOKEN_KEY);
    } catch {
      // Best effort.
    }
  }
}
