import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import enUS from "./locales/en-US.json";
import ptBR from "./locales/pt-BR.json";

export const supportedLanguages = ["pt-BR", "en-US"] as const;
export type AppLanguage = (typeof supportedLanguages)[number];
const languageStorageKey = "nexus-language";

function getInitialLanguage(): AppLanguage {
  try {
    const savedLanguage = localStorage.getItem(languageStorageKey);
    if (savedLanguage === "pt-BR" || savedLanguage === "en-US") return savedLanguage;
  } catch {
    // Keep Portuguese as the default when storage is unavailable.
  }

  return "pt-BR";
}

void i18n.use(initReactI18next).init({
  resources: {
    "pt-BR": { translation: ptBR },
    "en-US": { translation: enUS },
  },
  lng: getInitialLanguage(),
  fallbackLng: "pt-BR",
  interpolation: { escapeValue: false },
});

function persistLanguage(language: string) {
  const appLanguage = language.startsWith("en") ? "en-US" : "pt-BR";
  if (typeof document !== "undefined") {
    document.documentElement.lang = appLanguage;
  }
  try {
    localStorage.setItem(languageStorageKey, appLanguage);
  } catch {
    // The selected language remains active for the current session.
  }
}

i18n.on("languageChanged", persistLanguage);
persistLanguage(i18n.language);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== languageStorageKey || !event.newValue) return;
    if (event.newValue === "pt-BR" || event.newValue === "en-US") {
      void i18n.changeLanguage(event.newValue);
    }
  });
}

export default i18n;

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: {
      translation: typeof ptBR;
    };
  }
}
