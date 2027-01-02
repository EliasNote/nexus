import { useThemeStore, type ThemePreference } from "@/config/themeStore";
import { ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const supportedThemes: ThemePreference[] = ["dark", "light", "system"];

export function ThemeSelect() {
  const { t } = useTranslation();
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="relative flex flex-col items-center justify-center gap-1 w-28 text-sm">
      <button
        type="button"
        aria-label={t("theme.accessibleLabel")}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
        className="flex items-center justify-center gap-1 theme-select cursor-pointer border border-line-strong bg-surface w-full py-2 text-primary pl-1"
      >
        <span>{t(`theme.${preference}`)}</span>
        <motion.span
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={{ duration: 0.2, ease: "easeInOut" }}
          className="flex"
        >
          <ChevronDown className="w-5 h-5" />
        </motion.span>
      </button>
      {isOpen && (
        <div
          role="listbox"
          aria-label={t("theme.accessibleLabel")}
          className="absolute left-0 top-full z-20 mt-1 flex w-full flex-col items-center justify-center border border-line-strong bg-surface text-primary"
        >
          {supportedThemes.map((value) => (
            <div
              key={value}
              role="option"
              aria-selected={value === preference}
              className="cursor-pointer hover:bg-surface-hover w-full py-2 flex justify-center items-center"
              onClick={() => {
                setPreference(value);
                setIsOpen(false);
              }}
            >
              {t(`theme.${value}`)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
