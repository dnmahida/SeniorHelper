import AsyncStorage from "@react-native-async-storage/async-storage";

export type AppMode = "parent" | "child";

const MODE_KEY = "seniorhelper.mode.v1";

/** Returns the saved mode, or null when the app has never had one picked. */
export async function loadMode(): Promise<AppMode | null> {
  try {
    const raw = await AsyncStorage.getItem(MODE_KEY);
    return raw === "parent" || raw === "child" ? raw : null;
  } catch {
    return null;
  }
}

export async function saveMode(mode: AppMode): Promise<void> {
  try {
    await AsyncStorage.setItem(MODE_KEY, mode);
  } catch {
    // Persistence is best-effort; the in-memory mode still applies.
  }
}
