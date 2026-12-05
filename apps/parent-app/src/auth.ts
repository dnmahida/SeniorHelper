import AsyncStorage from "@react-native-async-storage/async-storage";

// The family token from pairing (see backend pairing flow). One token per
// device; parent mode and child mode on the same phone share it.
const TOKEN_KEY = "seniorhelper.familyToken.v1";

// Stable per-device id (random, created once). The server uses it only to
// scope the optional 4-digit app PIN to this device — it is not a secret
// and is never a credential on its own (every call still needs the
// family / auth-session token).
const DEVICE_KEY = "seniorhelper.deviceId.v1";

export async function loadToken(): Promise<string | null> {
  try {
    return (await AsyncStorage.getItem(TOKEN_KEY)) || null;
  } catch {
    return null;
  }
}

export async function saveToken(token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Persistence is best-effort; the in-memory token still applies.
  }
}

export async function clearToken(): Promise<void> {
  try {
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch {
    // Best effort.
  }
}

function newDeviceId(): string {
  // Not a UUID lib — enough entropy for a per-device label (128 bits).
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Returns the stored device id, creating and saving one on first call. */
export async function loadDeviceId(): Promise<string> {
  try {
    const existing = await AsyncStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const created = newDeviceId();
    await AsyncStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    // Storage unavailable — fall back to an in-memory id. The PIN gate
    // degrades (a new id each launch means "no PIN set"), never crashes.
    return `mem-${newDeviceId()}`;
  }
}
