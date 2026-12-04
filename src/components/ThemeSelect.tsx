import { useThemeStore, type ThemePreference } from "@/config/themeStore";
import { useTranslation } from "react-i18next";

export function ThemeSelect() {
  const { t } = useTranslation();
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);
  return (
    <label className="flex flex-wrap items-center gap-3 text-sm text-primary">
      <span>{t("theme.label")}</span>
      <select
        aria-label={t("theme.accessibleLabel")}
        value={preference}
        onChange={(event) => setPreference(event.target.value as ThemePreference)}
        className="theme-select cursor-pointer border border-line-strong bg-surface px-3 py-2 text-primary outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <option value="dark">{t("theme.dark")}</option>
        <option value="light">{t("theme.light")}</option>
        <option value="system">{t("theme.system")}</option>
      </select>
    </label>
  );
}
