import { useState } from "react";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView, StyleSheet } from "react-native";
import { HomeScreen } from "./src/screens/HomeScreen";
import { SessionScreen } from "./src/screens/SessionScreen";
import { Lang } from "./src/strings";
import { theme } from "./src/theme";

type Route = "home" | "session";

export default function App() {
  const [route, setRoute] = useState<Route>("home");
  const [lang, setLang] = useState<Lang>("en");

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      {route === "home" ? (
        <HomeScreen
          lang={lang}
          onLangChange={setLang}
          onHelp={() => setRoute("session")}
        />
      ) : (
        <SessionScreen lang={lang} onEnd={() => setRoute("home")} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: theme.colors.background, flex: 1 },
});
