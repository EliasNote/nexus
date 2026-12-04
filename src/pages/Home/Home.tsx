import { useThemeStore } from "@/config/themeStore";
import { Monitor, Moon, Sun } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { exists as fsExists } from "@tauri-apps/plugin-fs";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { dashboardRoute, manualRoute } from "@/App";
import { useStorageSync } from "@/hooks/useStorageSync";
import {
  getCryptoService,
  initCryptoWorker,
  useCloudStore,
} from "@/hooks/useCloudStore";
import { motion } from "motion/react";
import type { Vault } from "@/utils/vault";
import { Input } from "../Dashboard/components/Credential/components/Input";
import LetterGlitch from "./components/LetterGlitch";
import { IconButton } from "./components/IconButton";
import { Step } from "./components/Step";
import { loadSettings } from "@/config/settingsStore";
import { CLOUD_OPTIONS } from "@/utils/constants";
import { BlueButton } from "./components/BlueButton";
import { GrayButton } from "./components/GrayButton";
import { logger } from "@/utils/logger";
import { useTranslation } from "react-i18next";
import { LanguageSelect } from "@/components/LanguageSelect";

export const Home = () => {
  const { t } = useTranslation();
  const theme = useThemeStore((state) => state.preference);
  const setTheme = useThemeStore((state) => state.setPreference);
  const nextTheme = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
  const themeNames = {
    light: t("theme.next.light"),
    dark: t("theme.next.dark"),
    system: t("theme.next.system"),
  };
  const themeLabel = t("theme.activate", {
    current: themeNames[theme],
    next: themeNames[nextTheme],
  });
  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const { upload, download, exists } = useStorageSync();
  const isDesktop = isTauri();

  const navigate = useNavigate();

  const inputRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [currentStep, setCurrentStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [isConfigLoaded, setIsConfigLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorContent, setErrorContent] = useState<string | null>(null);

  const isTokenValid = useCloudStore((state) => state.isTokenValid);
  const activeProvider = useCloudStore((state) => state.activeProvider);
  const vaultPath = useCloudStore((state) => state.vaultPath);
  const setVault = useCloudStore((state) => state.setVault);
  const setEncryptedVault = useCloudStore((state) => state.setEncryptedVault);
  const setSummaryVault = useCloudStore((state) => state.setSummaryVault);
  const setVaultPath = useCloudStore((state) => state.setVaultPath);
  const setActiveProvider = useCloudStore((state) => state.setActiveProvider);

  useEffect(() => {
    const init = async () => {
      const settings = await loadSettings();

      if (settings) {
        const pathStillExists = await fsExists(settings.vaultPath);
        if (pathStillExists) {
          setVaultPath(settings.vaultPath);
          setActiveProvider(settings.provider);
        }
      }
      setIsConfigLoaded(true);
      logger.debug("Configuracoes carregadas");
    };
    if (isDesktop) init();
  }, [setActiveProvider, setVaultPath]);

  const nextStep = () => {
    setDirection(1);
    setCurrentStep((prev) => prev + 1);
  };

  useEffect(() => {
    const image = new Image();
    image.src = "/loading.webp";
    image.decode().catch(() => {});
  }, []);

  const prevStep = () => {
    setDirection(-1);
    setCurrentStep((prev) => prev - 1);
  };

  const handleConcluir = async () => {
    try {
      if (!password) {
        setErrorContent(t("home.enterMasterPassword"));
        return;
      }

      setIsLoading(true);
      setErrorContent(null);

      initCryptoWorker();

      const data = await exists();

      if (data) {
        logger.debug("Vault existente encontrado");
        const encryptedVault = await download();

        if (!encryptedVault) {
          throw new Error(t("home.vaultReadError"));
        }

        const isValidEnvelope = Boolean(encryptedVault?.encrypted_vault?.iv);

        if (!isValidEnvelope) {
          throw new Error(
            t("home.cloudVaultReadError"),
          );
        }

        let vault: Vault;
        try {
          vault = await getCryptoService().decryptVault(
            encryptedVault,
            password,
          );
        } catch (error) {
          logger.error("Erro ao descriptografar", error);
          setErrorContent(t("home.incorrectPassword"));
          setIsLoading(false);
          return;
        }

        const summaryVault = await getCryptoService().getInitialData(vault);
        setSummaryVault(summaryVault);
        setEncryptedVault(encryptedVault);
        setVault(vault);
      } else {
        logger.debug("Vault inexistente, inicializando novo cofre");
        const vault = await getCryptoService().setupInitialVault(password);
        const encryptedVault = await getCryptoService().encryptVault(vault);
        await upload(encryptedVault);
        setEncryptedVault(encryptedVault);
        setVault(vault);
        setSummaryVault(await getCryptoService().getInitialData(vault));
      }

      if (inputRef.current) {
        inputRef.current.value = "";
      }
      setPassword("");
      setIsLoading(false);
      navigate(dashboardRoute);
    } catch (error) {
      logger.error("Erro geral ao inicializar o vault", error);
      setErrorContent(
        error instanceof Error
          ? error.message
          : t("home.unexpectedSyncError"),
      );
      setIsLoading(false);
    }
  };

  const canContinue =
    (isConfigLoaded && activeProvider === "local" && vaultPath !== null) ||
    (isConfigLoaded && activeProvider === "git" && vaultPath !== null) ||
    (activeProvider === "google" && isTokenValid);

  return (
    <div className="nexus-home relative h-full overflow-hidden text-primary">
      <LetterGlitch
        glitchSpeed={25}
        centerVignette={true}
        outerVignette={false}
        smooth={false}
        classname="home-wallpaper fixed inset-0 z-0 pointer-events-none"
      />
      <div className="absolute right-5 top-5 z-20 flex items-center gap-2">
        <LanguageSelect />
        <button
          type="button"
          aria-label={themeLabel}
          title={themeLabel}
          onClick={() => setTheme(nextTheme)}
          className="flex h-10 w-10 cursor-pointer items-center justify-center border border-line-strong bg-surface text-primary transition-colors hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <ThemeIcon size={20} aria-hidden="true" />
        </button>
      </div>
      <section className="relative z-10 flex h-full items-center justify-center">
        {/*<button className="bg-red-500 w-100 h-50" onClick={remove}>APAGAR ESSA COISA</button>*/}
        {currentStep === 0 && (
          <Step key="step0" direction={direction}>
            <div className="flex flex-col items-center justify-center gap-[20px]">
              <div className="flex flex-row items-center justify-center gap-[10px] text-[64px]">
                <img
                  src="/logo.svg"
                  alt="Logo"
                  className="nexus-logo w-[124px]"
                />
                <h1 className="font-medium">Nexus</h1>
              </div>
              <div className="flex gap-3">
                <BlueButton text={t("home.start")} onClick={nextStep} />
                <GrayButton
                  text={t("home.manual")}
                  onClick={() => navigate(manualRoute)}
                />
              </div>
            </div>
          </Step>
        )}

        {currentStep === 1 && (
          <Step key="step1" direction={direction}>
            <div className="flex flex-col items-center gap-[10px]">
              <div className="w-full max-w-[384px] flex flex-col gap-[10px] items-start">
                {CLOUD_OPTIONS.map((option) => {
                  const platform = isDesktop ? "desktop" : "web";

                  if (!option.type.includes(platform)) {
                    return null;
                  }

                  const cloudOptionText = option.id === "local"
                    ? { title: t("cloud.local.title"), subtitle: t("cloud.local.subtitle") }
                    : option.id === "git"
                      ? { title: t("cloud.git.title"), subtitle: t("cloud.git.subtitle") }
                      : { title: t("cloud.google.title"), subtitle: t("cloud.google.subtitle") };

                  return (
                    <IconButton
                      id={option.id}
                      key={option.id}
                      icon={
                        <option.icon
                          width={22}
                          height={22}
                          strokeWidth={1.5}
                          className="text-muted"
                        />
                      }
                      title={cloudOptionText.title}
                      subtitle={cloudOptionText.subtitle}
                    />
                  );
                })}
              </div>
              <div className="flex gap-3 items-start">
                <BlueButton
                  text={t("home.next")}
                  onClick={nextStep}
                  disabled={!canContinue}
                />
                <GrayButton text={t("home.previous")} onClick={prevStep} />
              </div>
            </div>
          </Step>
        )}
        {currentStep === 2 && !isLoading && (
          <Step key="step2" direction={direction}>
            <div className="flex w-[min(384px,calc(100vw-32px))] flex-col items-center gap-4">
              <div className="flex w-full flex-col items-start">
                <p className="mb-1.5 text-sm font-bold">{t("home.masterPassword")}</p>
                <Input
                  autoFocus={true}
                  isPasswordIcon={true}
                  value={password}
                  onChange={(val) => {
                    setPassword(val);
                    if (errorContent) setErrorContent(null);
                  }}
                  errorContent={errorContent}
                />
              </div>
              <div className="flex gap-3">
                <BlueButton
                  text={t("home.finish")}
                  onClick={async () => {
                    setIsLoading(true);
                    await handleConcluir();
                    setIsLoading(false);
                  }}
                />
                <GrayButton text={t("home.previous")} onClick={prevStep} />
              </div>
            </div>
          </Step>
        )}
        {currentStep === 2 && isLoading && (
          <div
            className="flex flex-col items-center gap-3"
            role="status"
            aria-live="polite"
          >
            <img
              src="/loading.webp"
              className="h-18 w-18 object-contain"
              alt=""
            />
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-sm text-secondary font-bold"
            >
              {t("home.openingVault")}
            </motion.p>
          </div>
        )}
      </section>
    </div>
  );
};

export default Home;
