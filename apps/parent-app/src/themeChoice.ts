import AsyncStorage from "@react-native-async-storage/async-storage";

export type ThemeChoice = "light" | "dark" | "system";

const THEME_KEY = "seniorhelper.theme.v1";

/** Returns the saved choice, or "dark" (the KYN-modern look) by default. */
export async function loadThemeChoice(): Promise<ThemeChoice> {
  try {
    const raw = await AsyncStorage.getItem(THEME_KEY);
    return raw === "light" || raw === "dark" || raw === "system" ? raw : "dark";
  } catch {
    return "dark";
  }
}

export async function saveThemeChoice(choice: ThemeChoice): Promise<void> {
  try {
    await AsyncStorage.setItem(THEME_KEY, choice);
  } catch {
    // Persistence is best-effort; the in-memory choice still applies.
  }
}
