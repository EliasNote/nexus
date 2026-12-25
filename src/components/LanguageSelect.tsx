import { supportedLanguages } from "@/i18n";
import { useTranslation } from "react-i18next";

export function LanguageSelect({ setLanguage }: { setLanguage?: (language: string) => void }) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage?.startsWith("en") ? "en-US" : "pt-BR";

  return (
    <label className="flex flex-wrap items-center gap-3 text-sm text-primary">
      <span>{t("language.label")}</span>
      <select
        aria-label={t("language.label")}
        value={language}
        onChange={(event) => {
          const nextLanguage = supportedLanguages.find(
            (supportedLanguage) => supportedLanguage === event.target.value,
          );
          if (nextLanguage) {
            void i18n.changeLanguage(nextLanguage);
            setLanguage?.(nextLanguage);
          }
        }}
        className="theme-select cursor-pointer border border-line-strong bg-surface px-3 py-2 text-primary outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        {supportedLanguages.map((value) => (
          <option value={value} key={value}>
            {t(value === "pt-BR" ? "language.portuguese" : "language.english")}
          </option>
        ))}
      </select>
    </label>
  );
}
