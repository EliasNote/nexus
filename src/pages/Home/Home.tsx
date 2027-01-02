import { useThemeStore } from "@/config/themeStore";
import { AlertCircle, Check, Copy, KeyRound, Monitor, Moon, RotateCcwKey, Sun, X } from "lucide-react";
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
import { IconButton } from "./components/IconButton";
import { Step } from "./components/Step";
import { loadSettings } from "@/config/settingsStore";
import { STORAGE_PROVIDERS } from "@/hooks/providers/registry";
import { BlueButton } from "./components/BlueButton";
import { GrayButton } from "./components/GrayButton";
import { logger } from "@/utils/logger";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { LanguageSelect } from "@/components/LanguageSelect";
import { NexusLogo } from "@/components/NexusLogo";
import { initialize } from "@/hooks/providers/ssh/sshSync";
import { copyToClipboard } from "@/utils/utils";
import NexusLetterBinaryBg from "./components/NexusLetterBinaryBg";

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
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isRecoveryScreen, setIsRecoveryScreen] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState("");
  const [currentStep, setCurrentStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [isConfigLoaded, setIsConfigLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorContent, setErrorContent] = useState<string | null>(null);
  const [isFirstUse, setIsFirstUse] = useState(true);
  const [recoveryPhrase, setRecoveryPhrase] = useState<string | null>(null);
  const [recoveryPhraseCopied, setRecoveryPhraseCopied] = useState(false);
  const [recoveryPhraseCopyError, setRecoveryPhraseCopyError] = useState(false);
  const [language, setLanguage] = useState(() =>
    (i18n.resolvedLanguage ?? i18n.language).startsWith("en") ? "en-US" : "pt-BR",
  );
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [isNewPasswordScreen, setIsNewPasswordScreen] = useState(false);
  const [recoveryVault, setRecoveryVault] = useState<Vault | null>(null);

  // SSH auto-connect state
  const [sshConnectStatus, setSshConnectStatus] = useState<"idle" | "connecting" | "error">("idle");
  const [sshConnectError, setSshConnectError] = useState<string | null>(null);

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

      if (settings && settings.vaultPath) {
        const needsVaultPath = settings.provider === "local" || settings.provider === "git";
        if (!needsVaultPath || (await fsExists(settings.vaultPath))) {
          setVaultPath(settings.vaultPath);
          if (settings.provider !== "ssh") {
            setActiveProvider(settings.provider);
          }
        }
      }

      setIsConfigLoaded(true);
      logger.debug("Configuracoes carregadas");
    };
    if (isDesktop) init();
  }, [isDesktop, setActiveProvider, setVaultPath]);

  useEffect(() => {
    if (currentStep !== 1 || !isDesktop) return;

    let mounted = true;

    const connect = async () => {
      const settings = await loadSettings();
      if (!mounted) return;

      const wasSsh = settings?.provider === "ssh" && settings?.config;
      const alreadyActive = activeProvider === "ssh";

      if (wasSsh && !alreadyActive) {
        setSshConnectStatus("connecting");
        setSshConnectError(null);

        try {
          await initialize(settings.config!);
          if (!mounted) return;
          setActiveProvider("ssh");
          setSshConnectStatus("idle");
          setSshConnectError(null);
        } catch (e) {
          if (!mounted) return;
          logger.error("Falha ao auto-conectar SSH", e);
          const detail = e instanceof Error ? e.message : String(e ?? "");
          setSshConnectError(
            detail.startsWith("HOST_KEY_CHANGED:")
              ? t("ssh.hostKeyChangedReconnect")
              : t("ssh.reconnectFailed"),
          );
          setSshConnectStatus("error");
        }
      }
    };

    connect();

    return () => { mounted = false; };
  }, [currentStep, isDesktop, activeProvider, setActiveProvider, t]);

  useEffect(() => {
    if (currentStep !== 2 || !activeProvider) {
      setIsFirstUse(false);
      return;
    }

    let active = true;

    exists().then((vaultExists) => {
      if (active) setIsFirstUse(vaultExists === false);
    }).catch((error) => {
      logger.error("Falha ao verificar se o cofre existe", error);
      if (active) setIsFirstUse(false);
    });

    return () => {
      active = false;
    };
  }, [currentStep, activeProvider, exists]);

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

  const handleRecovery = async (recoveryInput: string) => {
    const recoveryPhrase = recoveryInput.trim();
    if (!recoveryPhrase) {
      setErrorContent(t("home.enterRecoveryPhrase"));
      return;
    }

    setIsLoading(true);
    setErrorContent(null);

    try {
      const data = await exists();
      if (!data) {
        setErrorContent(t("home.vaultNotFound"));
        return;
      }

      const oldEncryptedVault = await download();
      if (!oldEncryptedVault) {
        throw new Error(t("home.vaultReadError"));
      }

      const oldVault = await getCryptoService().decryptVault(
        oldEncryptedVault,
        true,
        recoveryPhrase,
      );

      setRecoveryVault(oldVault);
      setNewPassword("");
      setConfirmNewPassword("");
      setIsNewPasswordScreen(true);
    } catch (error) {
      logger.error("Erro ao descriptografar a frase de recupera??o", error);
      setErrorContent(
        error instanceof Error
          ? error.message
          : t("home.unexpectedSyncError"),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCompleteRecovery = async () => {
    if (!newPassword.trim()) {
      setErrorContent(t("home.enterMasterPassword"));
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorContent(t("home.passwordsDoNotMatch"));
      return;
    }
    if (!recoveryVault) return;

    setIsLoading(true);
    setErrorContent(null);
    try {
      const {
        vault: newVault,
        encryptedVault: newEncryptedVault,
        recoveryPhrase: newRecoveryPhrase,
      } = await getCryptoService().setupInitialVault(
        newPassword,
        language,
        recoveryVault,
      );
      await upload(newEncryptedVault);

      setEncryptedVault(newEncryptedVault);
      setVault(newVault);
      setSummaryVault(await getCryptoService().getInitialData(newVault));
      setRecoveryPhrase(newRecoveryPhrase);
      setRecoveryPhraseCopied(false);
      setRecoveryPhraseCopyError(false);
      setIsNewPasswordScreen(false);
      setIsRecoveryScreen(false);
      setRecoveryVault(null);
      setNewPassword("");
      setConfirmNewPassword("");
    } catch (error) {
      logger.error("Erro ao atualizar o acesso ao cofre", error);
      setErrorContent(
        error instanceof Error
          ? error.message
          : t("home.unexpectedSyncError"),
      );
    } finally {
      setIsLoading(false);
    }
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
      let newRecoveryPhrase: string | null = null;

      if (data) {
        logger.debug("Vault existente encontrado");
        const encryptedVault = await download();

        if (!encryptedVault) {
          throw new Error(t("home.vaultReadError"));
        }

        let vault: Vault;
        try {
          vault = await getCryptoService().decryptVault(encryptedVault, false, password);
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
        const { vault, encryptedVault, recoveryPhrase } = await getCryptoService().setupInitialVault(password, language);
        await upload(encryptedVault);
        setEncryptedVault(encryptedVault);
        setVault(vault);
        setSummaryVault(await getCryptoService().getInitialData(vault));
        newRecoveryPhrase = recoveryPhrase;
        setRecoveryPhraseCopied(false);
        setRecoveryPhraseCopyError(false);
      }

      if (inputRef.current) {
        inputRef.current.value = "";
      }
      setPassword("");
      setIsLoading(false);
      if (newRecoveryPhrase) {
        setRecoveryPhrase(newRecoveryPhrase);
        return;
      }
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

  const handleCopyRecoveryPhrase = async () => {
    if (!recoveryPhrase) return;

    try {
      await copyToClipboard(recoveryPhrase);
      setRecoveryPhraseCopied(true);
      setRecoveryPhraseCopyError(false);
      window.setTimeout(() => setRecoveryPhraseCopied(false), 1500);
    } catch (error) {
      logger.error("Falha ao copiar a frase de recuperação", error);
      setRecoveryPhraseCopyError(true);
    }
  };

  const handleFinishNewVaultSetup = () => {
    if (!recoveryPhrase) return;
    setRecoveryPhrase(null);
    navigate(dashboardRoute);
  };

  const isSshConnecting = sshConnectStatus === "connecting" && activeProvider !== "ssh";

  const canContinue = !isSshConnecting && activeProvider
    ? STORAGE_PROVIDERS[activeProvider].canContinue({
        isConfigLoaded,
        isTokenValid,
        vaultPath,
      })
    : false;

  return (
    <div className="nexus-home relative h-full overflow-hidden text-primary">
      <NexusLetterBinaryBg glitchSpeed={25} theme="auto" />
      <div className="absolute right-5 top-5 z-20 flex items-center gap-2">
        <LanguageSelect setLanguage={setLanguage} />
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
                <NexusLogo className="w-[124px] shrink-0 text-primary" />
                <h1 className="font-medium">Nexus</h1>
              </div>
              <div className="flex gap-3">
                <GrayButton
                  text={t("home.manual")}
                  onClick={() => navigate(manualRoute)}
                />
                <BlueButton text={t("home.start")} onClick={nextStep} />
              </div>
            </div>
          </Step>
        )}

        {currentStep === 1 && (
          <Step key="step1" direction={direction}>
            <div className="flex flex-col items-center gap-[10px]">
              {sshConnectStatus === "connecting" && (
                <div className="w-full max-w-[384px] mb-2 p-3 border border-line-focus bg-surface-low text-primary text-sm flex items-center gap-2 animate-slide-down">
                  <svg className="flex-shrink-0 w-5 h-5 text-brand animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
                    <path d="M12 2a10 10 0 0 1 10 10" strokeOpacity="1" strokeLinecap="round" />
                  </svg>
                  <div className="flex-1">
                    <p className="font-medium">{t("ssh.reconnectingTitle")}</p>
                    <p className="text-faint text-xs">{t("ssh.reconnectingHint")}</p>
                  </div>
                </div>
              )}
              {sshConnectError && sshConnectStatus !== "idle" && activeProvider !== "ssh" && (
                <div className="w-full max-w-[384px] mb-2 p-3 border border-line-strong bg-surface-low text-primary text-sm flex items-start gap-2 animate-slide-down">
                  <AlertCircle className="text-warning" />
                  <div className="flex-1">
                    <p className="font-medium text-warning">{t("ssh.reconnectFailedTitle")}</p>
                    <p className="text-faint">{sshConnectError}</p>
                  </div>
                </div>
              )}
              <div className="w-full max-w-[384px] flex flex-col gap-[10px] items-start">
                {Object.values(STORAGE_PROVIDERS).map((option) => {
                  const platform = isDesktop ? "desktop" : "web";

                  if (!option.type.some((supportedPlatform) => supportedPlatform === platform)) {
                    return null;
                  }

                  const isAutoConnecting = sshConnectStatus === "connecting";
                  const isSshCard = option.id === "ssh";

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
                      title={t(option.titleKey)}
                      subtitle={t(option.subtitleKey)}
                      isLoading={isSshCard && isAutoConnecting}
                      disabled={isAutoConnecting && !isSshCard}
                    />
                  );
                })}
              </div>
              <div className="flex gap-3 items-start">
                <GrayButton text={t("home.previous")} onClick={prevStep} disabled={isSshConnecting} />
                <BlueButton
                  text={t("home.next")}
                  onClick={nextStep}
                  disabled={!canContinue || isSshConnecting}
                />
              </div>
            </div>
          </Step>
        )}
        {currentStep === 2 && (!isLoading || isRecoveryScreen) && (
          <Step key="step2" direction={direction}>
            <div className="flex w-[min(384px,calc(100vw-32px))] items-center flex-col gap-4">
              {!isRecoveryScreen && isFirstUse && (
                <h2 className="text-xl self-start font-bold">{t("home.createVault")}</h2>
              )}
              <div className="flex w-full flex-col gap-3">
                <div className="w-full">
                  <p className="text-sm font-bold mb-[-1px]">{t("home.masterPassword")}</p>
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
                {isFirstUse && (
                  <div className="w-full">
                    <p className="text-sm font-bold mb-[-1px]">{t("home.confirmPassword")}</p>
                    <Input
                      isPasswordIcon={true}
                      value={confirmPassword}

                      onChange={(val) => {
                        setConfirmPassword(val);
                        if (errorContent) setErrorContent(null);
                      }}
                      errorContent={(isFirstUse && confirmPassword.trim() !== "") && password !== confirmPassword ? t("home.passwordsDoNotMatch") : null}
                    />
                  </div>
                )}
              </div>
              {!isFirstUse && (
                <button
                  onClick={() => {
                    setRecoveryInput("");
                    setIsRecoveryScreen(true);
                  }}
                  className="self-start cursor-pointer text-sm text-[var(--link)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand mt-[-10px]"
                >
                  {t("home.forgotPassword")}
                </button>
              )}
              <div className="flex gap-3">
                <GrayButton text={t("home.previous")} onClick={prevStep} />
                <BlueButton
                  text={t("home.finish")}
                  disabled={password.trim() === "" || (isFirstUse && confirmPassword.trim() === "") || (isFirstUse && password !== confirmPassword)}
                  onClick={async () => {
                    setIsLoading(true);
                    await handleConcluir();
                    setIsLoading(false);
                  }}
                />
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
        {isRecoveryScreen && !isNewPasswordScreen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsRecoveryScreen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="recover-vault-title"
            className="recovery-dialog w-full max-w-lg border border-line-strong bg-surface p-5 text-primary shadow-2xl sm:p-6"
          >
            <div className="mb-5 flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center border border-brand bg-brand text-white shadow-sm">
                <KeyRound size={21} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="recover-vault-title" className="text-lg font-bold">
                  {t("home.recoverVaultTitle")}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-secondary">
                  {t("home.recoverVaultDescription")}
                </p>
              </div>
              <button
                type="button"
                aria-label={t("home.backToPassword")}
                onClick={() => setIsRecoveryScreen(false)}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center border border-line bg-surface-raised text-secondary transition-colors hover:bg-surface-active hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <label htmlFor="recovery-phrase-input" className="mb-2 block text-xs font-bold tracking-wide text-muted">
              {t("home.recoveryPhraseLabel")}
            </label>
            <textarea
              id="recovery-phrase-input"
              autoFocus
              value={recoveryInput}
              onChange={(event) => setRecoveryInput(event.target.value)}
              placeholder={t("home.recoveryPhrasePlaceholder")}
              rows={4}
              spellCheck={false}
              autoComplete="off"
              className="min-h-28 w-full resize-y border border-line-strong bg-surface-low p-3 text-sm text-primary placeholder:text-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            />

            {errorContent && !isLoading && (
              <p role="alert" className="mt-3 text-sm text-danger">
                {errorContent}
              </p>
            )}

            <div className="mt-5 flex flex-row gap-2 justify-between">
              <GrayButton
                text={t("home.backToPassword")}
                onClick={() => setIsRecoveryScreen(false)}
                className="w-full px-4 py-2.5 sm:w-fit"
              />
              <BlueButton
                text={t("home.recoverVaultAction")}
                onClick={() => void handleRecovery(recoveryInput)}
                disabled={!recoveryInput.trim() || isLoading}
                className="w-full px-4 py-2.5 sm:w-fit"
              />
            </div>
          </section>
        </div>
      )}
      {isRecoveryScreen && isNewPasswordScreen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-recovery-password-title"
            className="recovery-dialog w-full max-w-lg border border-line-strong bg-surface p-5 text-primary shadow-2xl sm:p-6"
          >
            <h2 id="new-recovery-password-title" className="text-lg font-bold">
              {t("home.newRecoveryPasswordTitle")}
            </h2>
            <p className="mt-1 text-sm text-secondary">
              {t("home.newRecoveryPasswordDescription")}
            </p>
            <div className="mt-5 flex w-full flex-col gap-3">
              <div className="w-full">
                <p className="text-sm font-bold mb-[-1px]">{t("home.masterPassword")}</p>
                <Input
                  autoFocus={true}
                  isPasswordIcon={true}
                  value={newPassword}
                  onChange={(val) => {
                    setNewPassword(val);
                    if (errorContent) setErrorContent(null);
                  }}
                  errorContent={!isLoading ? errorContent : null}
                />
              </div>
              <div className="w-full">
                <p className="text-sm font-bold mb-[-1px]">{t("home.confirmPassword")}</p>
                <Input
                  isPasswordIcon={true}
                  value={confirmNewPassword}
                  onChange={(val) => {
                    setConfirmNewPassword(val);
                    if (errorContent) setErrorContent(null);
                  }}
                  errorContent={
                    confirmNewPassword.trim() !== "" && newPassword !== confirmNewPassword
                      ? t("home.passwordsDoNotMatch")
                      : null
                  }
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <BlueButton
                text={t("home.saveNewRecoveryPassword")}
                onClick={() => void handleCompleteRecovery()}
                disabled={
                  newPassword.trim() === "" ||
                  confirmNewPassword.trim() === "" ||
                  newPassword !== confirmNewPassword ||
                  isLoading
                }
                className="w-full px-4 py-2.5 sm:w-fit"
              />
            </div>
          </section>
        </div>
      )}
      {recoveryPhrase  && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="recovery-phrase-title"
            className="recovery-dialog w-full max-w-xl overflow-y-auto border border-line-focus bg-surface p-3 text-primary shadow-2xl sm:p-4 flex flex-col gap-3"
          >
            <div className="mb-2 flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center border border-brand bg-brand text-white shadow-sm">
                <RotateCcwKey size={22} aria-hidden="true" />
              </div>
              <div>
                <h2 id="recovery-phrase-title" className="text-lg font-bold">
                  {t("home.recoveryPhraseTitle")}
                </h2>
                <p className="text-sm text-secondary">
                  {t("home.recoveryPhraseDescription")}
                </p>
              </div>
            </div>

            <div className="mb-2 border border-warning/50 border-l-4 border-l-warning bg-warning/10 p-3 text-sm text-primary">
              <p className="font-semibold text-warning">{t("home.recoveryPhraseWarningTitle")}</p>
              <p className="text-secondary">{t("home.recoveryPhraseWarning")}</p>
            </div>

            <div className="border border-line bg-surface-low p-4 sm:p-5">
              <p className="select-text break-words font-mono text-sm font-semibold leading-7 text-primary sm:text-base">
                {recoveryPhrase}
              </p>
            </div>

            <div className="w-full flex justify-between gap-2 mt-2 text-sm text-secondary">
              <button
                type="button"
                onClick={() => void handleCopyRecoveryPhrase()}
                className="inline-flex min-h-10 items-center gap-2 border border-line-focus bg-surface-raised px-4 text-sm font-semibold text-primary transition-colors hover:bg-surface-raised/70 cursor-pointer"
              >
                {recoveryPhraseCopied ? (
                  <Check size={16} className="text-success" aria-hidden="true" />
                ) : (
                  <Copy size={16} aria-hidden="true" />
                )}
                {recoveryPhraseCopied
                  ? t("home.recoveryPhraseCopied")
                  : t("home.copyRecoveryPhrase")}
              </button>
              <BlueButton
                text={t("home.continueWithRecoveryPhrase")}
                onClick={handleFinishNewVaultSetup}
                className="w-fit h-fit px-4 py-2.5"
              />
            </div>
            
            {recoveryPhraseCopyError && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {t("home.recoveryPhraseCopyError")}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default Home;
