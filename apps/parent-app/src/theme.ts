// SeniorHelper theme — "Pearl + Slate", dark-first, senior-usable.
//
// Design language (Combo 1, chosen 2026-12-04 after the user rejected
// amber and banned green, teal, and amber entirely — "No green/teal and
// amber"):
//
// DARK (flagship, default for fresh installs): near-black navy
// background #080D18, dark navy cards #101828 with thin slate borders
// #1E293B, white primary text, gray-blue secondary #94A3B8. ALL primary
// buttons are soft lavender-grey #C7D2FE with dark text #0F172A —
// including the 180px HELP ME circle, which also gets a lavender
// halo. The button fill is EXACTLY the headline's second line
// ("Help is one tap away." is #C7D2FE) — the user asked 2026-12-05:
// "Change the color same as what you used for help is one tap away
// text". (The muted slate-grey #475569 buttons were built 2026-12-05
// and replaced the same night; the soft-white pearl buttons were
// rejected 2026-12-05 — "not bright white".) Status dots, pills,
// focus rings, and logo marks are neutral slate/pearl (#CBD5E1 /
// #94A3B8 family). Red is danger only.
//
// LIGHT (same combo, mirrored): warm off-white page #F7F6F2, white
// cards, warm-stone borders, near-black text #16181D, slate-grey
// secondary #5F6F7E. All primary buttons are the same lavender-grey
// #C7D2FE fill with dark text #0F172A. The headline second line
// stays muted slate-indigo #4F46E5 in light — #C7D2FE as TEXT on the
// light page is only ~1.6:1, too weak to read; the match is
// button-fill-to-headline in dark (the theme the user sees), and the
// light buttons still use the same #C7D2FE fill with dark text, where
// the contrast is measured text-on-fill and is fine. Never bright
// teal/green/amber.
//
// Restraint is the whole look: flat cards defined by 1px borders, NOT
// elevation — only the hero has a very soft diffuse shadow. Glow blobs
// are two large soft washes clipped by the hero card — lavender
// top-right, slate bottom-left — never overlapping text. No gradients
// on text, no bright saturated color, no photos.
//
// Type: body 17px (the old 20px floor is dropped — the user found it
// too big), subhead 17–18px, section headings 26–28px bold, card
// titles 17–18px semibold, stat numbers 30–32px extra-bold. What
// STAYS big: 56px+ touch targets, the 180px HELP ME button, the
// pairing code, one clear action per screen.
// Radii: hero 24px, cards/stats 16px, inputs 12–14px, pills fully round.
// Gaps 20–24px between cards, 24–32px between blocks, generous hero
// padding (~48px).
//
// Contrast (measured, WCAG): dark — dark text #0F172A on lavender
// button #C7D2FE 11.97:1, lavender #C7D2FE on #080D18 ~13:1, body
// white ~18:1, muted #94A3B8 ~7.6:1. Light — dark text #0F172A on
// #C7D2FE 11.97:1, indigo #4F46E5 on white ~6.3:1, muted #5F6F7E on
// #F7F6F2 ~4.8:1. "Success" states are neutral slate now (green is
// banned) — meaning is carried by the words, not color.
import { createContext, useContext } from "react";

export type ThemeColors = {
  background: string;
  surface: string;
  surfaceMuted: string;
  surfaceElevated: string;
  primary: string;
  onPrimary: string;
  primaryText: string;
  primaryDeep: string;
  primaryDark: string;
  primarySoft: string;
  primaryRing: string;
  accent: string;
  accentSoft: string;
  accentDeep: string;
  danger: string;
  dangerText: string;
  dangerDeep: string;
  dangerSoft: string;
  dangerRing: string;
  success: string;
  successText: string;
  successSoft: string;
  button: string;
  onButton: string;
  buttonDeep: string;
  buttonRing: string;
  buttonBorder: string;
  text: string;
  textLight: string;
  border: string;
  borderStrong: string;
  warningBg: string;
  warningText: string;
  glowLavender: string;
  glowSlate: string;
  inputBg: string;
  white: string;
  black: string;
};

const lightColors: ThemeColors = {
  background: "#F7F6F2",
  surface: "#FFFFFF",
  surfaceMuted: "#F0EEE9",
  surfaceElevated: "#FFFFFF",
  primary: "#475569",
  onPrimary: "#FFFFFF",
  primaryText: "#4F46E5",
  primaryDeep: "#3730A3",
  primaryDark: "#3730A3",
  primarySoft: "#E0E7FF",
  primaryRing: "rgba(79, 70, 229, 0.12)",
  accent: "#64748B",
  accentSoft: "#F1F5F9",
  accentDeep: "#334155",
  danger: "#D92D20",
  dangerText: "#D92D20",
  dangerDeep: "#A32015",
  dangerSoft: "#FDECEA",
  dangerRing: "rgba(217, 45, 32, 0.12)",
  success: "#475569",
  successText: "#334155",
  successSoft: "#F1F5F9",
  button: "#C7D2FE",
  onButton: "#0F172A",
  buttonDeep: "#A5B4FC",
  buttonRing: "rgba(199, 210, 254, 0.25)",
  buttonBorder: "#C7D2FE",
  text: "#16181D",
  textLight: "#5F6F7E",
  border: "#E8E6E1",
  borderStrong: "#D6D3D1",
  warningBg: "#F1F5F9",
  warningText: "#334155",
  glowLavender: "rgba(199, 210, 254, 0.45)",
  glowSlate: "rgba(148, 163, 184, 0.20)",
  inputBg: "#FFFFFF",
  white: "#FFFFFF",
  black: "#000000",
};

const darkColors: ThemeColors = {
  background: "#080D18",
  surface: "#101828",
  surfaceMuted: "#0D1424",
  surfaceElevated: "#16203A",
  primary: "#CBD5E1",
  onPrimary: "#0F172A",
  primaryText: "#C7D2FE",
  primaryDeep: "#E0E7FF",
  primaryDark: "#C7D2FE",
  primarySoft: "#1E293B",
  primaryRing: "rgba(199, 210, 254, 0.16)",
  accent: "#94A3B8",
  accentSoft: "#1E293B",
  accentDeep: "#CBD5E1",
  danger: "#CE352B",
  dangerText: "#F87171",
  dangerDeep: "#F87171",
  dangerSoft: "#2A1215",
  dangerRing: "rgba(206, 53, 43, 0.18)",
  success: "#CBD5E1",
  successText: "#E2E8F0",
  successSoft: "#1E293B",
  button: "#C7D2FE",
  onButton: "#0F172A",
  buttonDeep: "#A5B4FC",
  buttonRing: "rgba(199, 210, 254, 0.25)",
  buttonBorder: "#C7D2FE",
  text: "#FFFFFF",
  textLight: "#94A3B8",
  border: "#1E293B",
  borderStrong: "#334155",
  warningBg: "#1E293B",
  warningText: "#E2E8F0",
  glowLavender: "rgba(199, 210, 254, 0.22)",
  glowSlate: "rgba(148, 163, 184, 0.18)",
  inputBg: "#05080F",
  white: "#FFFFFF",
  black: "#000000",
};

export type Theme = {
  colors: ThemeColors;
  fontSize: {
    hero: number;
    display: number;
    title: number;
    huge: number;
    large: number;
    medium: number;
    small: number;
    micro: number;
    stat: number;
  };
  spacing: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
  radius: { sm: number; card: number; xl: number; button: number; pill: number };
  shadow: {
    card: {
      elevation: number;
      shadowColor: string;
      shadowOffset: { height: number; width: number };
      shadowOpacity: number;
      shadowRadius: number;
    };
    elevated: {
      elevation: number;
      shadowColor: string;
      shadowOffset: { height: number; width: number };
      shadowOpacity: number;
      shadowRadius: number;
    };
    button: {
      elevation: number;
      shadowColor: string;
      shadowOffset: { height: number; width: number };
      shadowOpacity: number;
      shadowRadius: number;
    };
  };
};

function createTheme(colors: ThemeColors, isDark: boolean): Theme {
  // Pearl + Slate restraint: flat cards defined by 1px borders, NOT
  // elevation. Light: no card shadow at all, only the hero keeps a very
  // soft diffuse shadow. Dark: subtle black shadows under the thin
  // borders.
  const shadowColor = isDark ? "#000000" : "#1C1917";
  const cardOpacity = isDark ? 0.3 : 0;
  const elevatedOpacity = isDark ? 0.4 : 0.06;
  const buttonOpacity = isDark ? 0.3 : 0.05;
  return {
    colors,
    fontSize: {
      hero: 46,
      display: 44,
      title: 28,
      huge: 36,
      large: 24,
      medium: 17,
      small: 15,
      micro: 13,
      stat: 32,
    },
    spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 40 },
    radius: { sm: 12, card: 16, xl: 24, button: 14, pill: 999 },
    shadow: {
      card: {
        elevation: isDark ? 3 : 0,
        shadowColor,
        shadowOffset: { height: 2, width: 0 },
        shadowOpacity: cardOpacity,
        shadowRadius: 12,
      },
      elevated: {
        elevation: 6,
        shadowColor,
        shadowOffset: { height: 6, width: 0 },
        shadowOpacity: elevatedOpacity,
        shadowRadius: 20,
      },
      button: {
        elevation: 2,
        shadowColor,
        shadowOffset: { height: 2, width: 0 },
        shadowOpacity: buttonOpacity,
        shadowRadius: 8,
      },
    },
  };
}

export const lightTheme: Theme = createTheme(lightColors, false);
export const darkTheme: Theme = createTheme(darkColors, true);

/** Backwards-compatible alias: the light theme. Prefer useTheme(). */
export const theme: Theme = lightTheme;

/** The active theme, provided by App. Screens read it with useTheme(). */
export const ThemeContext = createContext<Theme>(lightTheme);

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
