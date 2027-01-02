import { isTauri } from "@tauri-apps/api/core";
import { create } from "zustand";
import { loadPreferences, saveThemeSetting } from "./settingsStore";

export type ThemePreference = "light" | "dark" | "system";
const storageKey = "nexus-theme";
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");

function readPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
  } catch { /* Appearance remains available when storage is restricted. */ }
  return "dark";
}

function writeLocalPreference(preference: ThemePreference) {
  try {
    localStorage.setItem(storageKey, preference);
  } catch {
    /* Keep the in-memory choice. */
  }
}

function applyTheme(preference: ThemePreference) {
  const resolved = preference === "system" ? (systemTheme.matches ? "dark" : "light") : preference;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  return resolved;
}

const initialPreference = readPreference();
export const useThemeStore = create<{
  preference: ThemePreference;
  resolved: "light" | "dark";
  setPreference: (preference: ThemePreference) => void;
}>((set) => ({
  preference: initialPreference,
  resolved: applyTheme(initialPreference),
  setPreference: (preference) => {
    writeLocalPreference(preference);
    if (typeof isTauri === "function" && isTauri()) {
      void saveThemeSetting(preference).catch(() => {});
    }
    set({ preference, resolved: applyTheme(preference) });
  },
}));

if (typeof isTauri === "function" && isTauri()) {
  void loadPreferences()
    .then(async ({ theme }) => {
      if (theme) {
        writeLocalPreference(theme);
        useThemeStore.setState({ preference: theme, resolved: applyTheme(theme) });
      } else {
        await saveThemeSetting(useThemeStore.getState().preference);
      }
    })
    .catch(() => {});
}

systemTheme.addEventListener("change", () => {
  if (useThemeStore.getState().preference === "system") {
    useThemeStore.setState({ resolved: applyTheme("system") });
  }
});
window.addEventListener("storage", (event) => {
  if (event.key === storageKey || event.key === null) {
    const preference = readPreference();
    useThemeStore.setState({ preference, resolved: applyTheme(preference) });
  }
});
