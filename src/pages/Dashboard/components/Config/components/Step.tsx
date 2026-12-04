import { AlertTriangle } from "lucide-react";
import { motion } from "motion/react";
import { BlueButton } from "@/pages/Home/components/BlueButton";
import { GrayButton } from "@/pages/Home/components/GrayButton";
import { useTranslation } from "react-i18next";

export const Step = (
  {
    setImportVaultStep,
    onClickGrayButton,
    onClickBlueButton,
    title,
    children,
  }:
    {
      setImportVaultStep: (value: boolean) => void
      onClickGrayButton: () => void
      onClickBlueButton: () => void
      title: string
      children: React.ReactNode
    }
) => {
  const { t } = useTranslation();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setImportVaultStep(false)}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.15 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-surface border border-line max-w-md w-full p-6 flex flex-col items-center text-center gap-4"
      >
        <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center text-danger">
          <AlertTriangle size={24} />
        </div>

        <div className="flex flex-col gap-1.5">
          <h4 className="text-lg font-bold text-primary">{title}</h4>
          <p className="text-sm text-primary">
            {children}
          </p>
        </div>

        <div className="flex gap-3 w-full mt-2">
          <GrayButton
            text={t("settings.back")}
            className="flex-1 py-2.5"
            onClick={onClickGrayButton}
          />
          <BlueButton
            text={t("git.continue")}
            className="flex-1"
            onClick={onClickBlueButton}
          />
        </div>
      </motion.div>
    </div>
  );
};
