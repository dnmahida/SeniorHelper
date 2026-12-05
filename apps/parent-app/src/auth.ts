import AsyncStorage from "@react-native-async-storage/async-storage";

// The family token from pairing (see backend pairing flow). One token per
// device; parent mode and child mode on the same phone share it.
const TOKEN_KEY = "seniorhelper.familyToken.v1";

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
