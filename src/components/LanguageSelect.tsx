import { supportedLanguages } from "@/i18n";
import { ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export function LanguageSelect({ setLanguage }: { setLanguage?: (language: string) => void }) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="relative flex flex-col items-center justify-center gap-1 w-23 text-sm">
      <button
        type="button"
        onClick={() => {
          setIsOpen(!isOpen);
        }}
        className="flex flex-wrap items-center justify-center gap-1 theme-select cursor-pointer border border-line-strong bg-surface w-full py-2 text-primary pl-1">
        <span>{language}</span>
        <motion.span
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={{ duration: 0.2, ease: "easeInOut" }}
          className="flex"
        >
          <ChevronDown className="w-5 h-5" />
        </motion.span>
      </button>
      {isOpen && (
        <div className="absolute left-0 top-full z-10 mt-1 flex w-full flex-col items-center justify-center border border-line-strong bg-surface text-primary">
          {supportedLanguages.map((value) => (
            <div
              key={value}
              className="cursor-pointer hover:bg-surface-hover w-full py-2 flex justify-center items-center"
              onClick={() => {
                void i18n.changeLanguage(value);
                setLanguage?.(value);
                setIsOpen(false);
              }}
            >
              {value}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// {supportedLanguages.map((value) => (
//   <option value={value} key={value} className=" w-full">
//     {t(value === "pt-BR" ? "language.portuguese" : "language.english")}
//   </option>
// ))}


{/* <select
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
  className="appearance-none outline-none"
>
  
</select> */}
