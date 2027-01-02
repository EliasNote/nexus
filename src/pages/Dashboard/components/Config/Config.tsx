import { ThemeSelect } from "@/components/ThemeSelect";
import { getCryptoService, useCloudStore } from "@/hooks/useCloudStore";
import { AUTO_SAVE_INTERVAL_OPTIONS } from "@/utils/constants";
import { AlertCircle, Check, CheckCircle2, ChevronDown, Download, ExternalLink, KeyRound, RefreshCw, Settings, Trash2, Upload, X } from "lucide-react";
import { save, open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, useRef } from "react";
import { Button } from "../Credential/components/Header/components/Button";
import type { EncryptedVault, VaultSummarizedData } from "@/utils/vault";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { isTauri } from "@tauri-apps/api/core";
import { useStorageSync } from "@/hooks/useStorageSync";
import { Input } from "../Credential/components/Input";
import { AnimatePresence, motion } from "motion/react";
import { BlueButton } from "@/pages/Home/components/BlueButton";
import { GrayButton } from "@/pages/Home/components/GrayButton";
import { Loading } from "@/components/Loading";
import { Step } from "./components/Step";
import { logger } from "@/utils/logger";
import { useTranslation } from "react-i18next";
import { LanguageSelect } from "@/components/LanguageSelect";
import { useUpdaterStore } from "@/hooks/useAppUpdater";
import type { TFunction } from "i18next";

function getAutoSaveTitle(
  milliseconds: number | undefined,
  t: TFunction,
) {
  const value = milliseconds ?? 0;
  if (value < 60000) {
    const seconds = value / 1000;
    return `${seconds} ${t(seconds === 1 ? "settings.second" : "settings.seconds")}`;
  }
  const minutes = value / 60000;
  return `${minutes} ${t(minutes === 1 ? "settings.minute" : "settings.minutes")}`;
}

export const Config = () => {
  const { t } = useTranslation();
  const summaryVault = useCloudStore((state) => state.summaryVault);
  const setSummaryVault = useCloudStore((state) => state.setSummaryVault);
  const vault = useCloudStore((state) => state.vault);
  const setVault = useCloudStore((state) => state.setVault);
  const setIsPendingSync = useCloudStore((state) => state.setIsPendingSync);
  const setIsSaving = useCloudStore((state) => state.setIsSaving);
  const encryptedVault = useCloudStore((state) => state.encryptedVault);
  const setEncryptedVault = useCloudStore((state) => state.setEncryptedVault);
  const { remove, disconnect } = useStorageSync();
  const [isOpen, setIsOpen] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const saveFeedbackTimerRef = useRef<number | null>(null);
  const [isDelete, setIsDelete] = useState(false);
  const [selectedOptionId, setSelectedOptionId] = useState<number>(
    AUTO_SAVE_INTERVAL_OPTIONS.findIndex((x) => x.value == summaryVault?.autoSaveInterval)
  );
  const [isImportPasswordOpen, setIsImportPasswordOpen] = useState(false);
  const [passwordImport, setPasswordImport] = useState("");
  const [passwordDelete, setPasswordDelete] = useState("");
  const [errorContent, setErrorContent] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const { upload } = useStorageSync();
  const [tempEncryptedVault, setTempEncryptedVault] = useState<EncryptedVault | null>(null);
  const [importVaultStep, setImportVaultStep] = useState<boolean>(false);
  const [deleteVaultStep, setDeleteVaultStep] = useState<boolean>(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [changePasswordSuccess, setChangePasswordSuccess] = useState(false);
  const isMouseDownOnBackdrop = useRef(false);
  const isDesktop = isTauri();

  const updaterStatus = useUpdaterStore((state) => state.status);
  const currentAppVersion = useUpdaterStore((state) => state.currentVersion);
  const availableUpdate = useUpdaterStore((state) => state.availableUpdate);
  const updaterErrorSource = useUpdaterStore((state) => state.errorSource);
  const loadCurrentVersion = useUpdaterStore((state) => state.loadCurrentVersion);
  const checkForUpdates = useUpdaterStore((state) => state.checkForUpdates);
  const openUpdateModal = useUpdaterStore((state) => state.openModal);
  const openReleasesPage = useUpdaterStore((state) => state.openReleasesPage);

  useEffect(() => {
    if (isDesktop) {
      void loadCurrentVersion();
    }
  }, [isDesktop, loadCurrentVersion]);

  useEffect(() => {
    return () => {
      if (saveFeedbackTimerRef.current !== null) {
        window.clearTimeout(saveFeedbackTimerRef.current);
      }
    };
  }, []);

  const handleSelectAutoSave = async (index: number) => {
    setIsOpen(false);
    if (index === selectedOptionId) return;

    setSelectedOptionId(index);
    const selectedOption = AUTO_SAVE_INTERVAL_OPTIONS[index];
    const { summaryVault: currentSummary, vault: currentVault } = useCloudStore.getState();
    if (!selectedOption || !currentSummary || !currentVault) return;

    logger.debug("Iniciando atualizacao automatica do intervalo de salvamento");
    if (saveFeedbackTimerRef.current !== null) {
      window.clearTimeout(saveFeedbackTimerRef.current);
    }

    const updatedSummaryVault: VaultSummarizedData = {
      ...currentSummary,
      autoSaveInterval: selectedOption.value,
    };
    setSummaryVault(updatedSummaryVault);
    const updatedVault = await getCryptoService().updateVaultFromSummary(
      currentVault,
      updatedSummaryVault,
    );
    setVault(updatedVault);
    setIsPendingSync(true);
    logger.debug("Intervalo de salvamento atualizado");

    setIsSaved(true);
    saveFeedbackTimerRef.current = window.setTimeout(() => {
      setIsSaved(false);
      saveFeedbackTimerRef.current = null;
    }, 1800);
  };

  const handleConfirmar = async () => {
    if (!passwordImport) {
      setErrorContent(t("settings.vaultPasswordRequired"));
      return;
    }

    setErrorContent(null);
    setIsLoading(true);
    try {
      logger.debug("Importacao de vault iniciada");

      const decryptedVault = await getCryptoService().decryptVault(tempEncryptedVault!, false, passwordImport);

      setVault(decryptedVault);
      setSummaryVault(await getCryptoService().getInitialData(decryptedVault));
      await upload(tempEncryptedVault!);
      setIsPendingSync(false)
      setEncryptedVault(tempEncryptedVault!);

      logger.info("Vault importado com sucesso");
      setIsLoading(false);
      setIsModalOpen(false);
      setIsImportPasswordOpen(false);
      setPasswordImport("");
      setTempEncryptedVault(null);
    } catch (e) {
      logger.error("Falha ao importar vault", e);
      setIsLoading(false);
      setIsModalOpen(true);
      setIsImportPasswordOpen(true);
      setErrorContent(t("settings.incorrectPassword"));
    }
  };

  const onExport = async () => {
    const encryptedData = await getCryptoService().encryptVault(vault!, encryptedVault?.key_slots ?? []);

    if (isTauri()) {
      const filePath = await save({
        filters: [{
          name: 'Nexus Vault',
          extensions: ['json']
        }],
        defaultPath: 'nexus-vault.json'
      });
      if (!filePath) return;

      await writeTextFile(filePath, JSON.stringify(encryptedData));
    } else {
      const blob = new Blob([JSON.stringify(encryptedData)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nexus-vault.json';
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const onImport = async () => {
    setErrorContent(null);

    let content;
    if (isTauri()) {
      setIsLoading(true);
      const filePath = await open({
        multiple: false,
        directory: false,
        filters: [{
          name: 'Nexus Vault',
          extensions: ['json']
        }]
      });

      if (!filePath) {
        setIsLoading(false);
        return;
      }

      content = await readTextFile(filePath as string);
    } else {
      content = await new Promise<string>((resolve, reject) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';

        input.onchange = (e) => {
          setIsLoading(true);
          const file = (e.target as HTMLInputElement).files?.[0];
          if (!file) {
            setIsLoading(false);
            return;
          }

          const reader = new FileReader();
          reader.onload = (event) => resolve(event.target?.result as string);
          reader.onerror = (err) => reject(err);
          reader.readAsText(file);
        };

        input.click();
      });
    }

    try {
      const encryptedVault: EncryptedVault = JSON.parse(content);
      setTempEncryptedVault(encryptedVault);
      setPasswordImport("");
      setErrorContent(null);
      setIsImportPasswordOpen(true);
      setIsModalOpen(true);
    } catch (e) {
      logger.error("Erro ao ler arquivo do cofre", e);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!passwordDelete) {
      setErrorContent(t("settings.vaultPasswordRequired"));
      return;
    }

    setIsLoading(true);
    setIsDelete(false);

    try {
      await getCryptoService().decryptVault(encryptedVault!, false, passwordDelete);
      await remove();
      setVault(null);
      setSummaryVault(null);
      setEncryptedVault(null);
      disconnect();
      setIsModalOpen(false);
    } catch (e) {
      logger.error("Falha ao excluir vault", e);
      setIsLoading(false);
      setIsModalOpen(true);
      setIsDelete(true);
      setErrorContent(t("settings.incorrectPassword"));
    } finally {
      setIsLoading(false);
    }
  };

  const closeChangePasswordModal = () => {
    if (isChangingPassword) return;
    setIsChangePasswordOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setErrorContent(null);
  };

  const handleChangePassword = async () => {
    if (isChangingPassword) return;

    const { vault: currentVault, encryptedVault: currentEncryptedVault } =
      useCloudStore.getState();

    if (!currentVault || !currentEncryptedVault) {
      setErrorContent(t("settings.vaultNotFound"));
      return;
    }

    if (!currentPassword || !newPassword.trim() || !confirmNewPassword.trim()) {
      setErrorContent(t("settings.allFieldsRequired"));
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setErrorContent(t("settings.passwordsDoNotMatch"));
      return;
    }

    setErrorContent(null);
    setChangePasswordSuccess(false);
    setIsChangingPassword(true);
    setIsSaving(true);

    try {
      let newEncryptedVault: EncryptedVault;
      try {
        newEncryptedVault = await getCryptoService().changeMasterPassword(
          currentEncryptedVault,
          currentPassword,
          newPassword,
          currentVault,
        );
      } catch (e) {
        logger.error("Falha ao validar/alterar senha mestra", e);
        setErrorContent(t("settings.incorrectPassword"));
        return;
      }

      try {
        await upload(newEncryptedVault);
      } catch (e) {
        logger.error("Falha ao atualizar vault no armazenamento em nuvem", e);
        setErrorContent(t("settings.failedToUpdateVault"));
        return;
      }

      setEncryptedVault(newEncryptedVault);
      setIsPendingSync(false);
      setChangePasswordSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");

      window.setTimeout(() => {
        setIsChangePasswordOpen(false);
      }, 1200);

      window.setTimeout(() => {
        setChangePasswordSuccess(false);
      }, 4500);
    } finally {
      setIsChangingPassword(false);
      setIsSaving(false);
    }
  };

  return (
    <section className="flex flex-col items-center w-full h-full overflow-y-auto p-7 text-primary">
      <div className="flex items-center flex-col max-w-[700px] w-full gap-10">
        <div className="flex gap-1 items-center justify-center mb-[-20px]">
          <Settings size={32} className="text-brand" />
          <h2 className="text-[24px] font-bold">
            {t("settings.title")}
          </h2>
        </div>
        <div className="w-full flex flex-col gap-3">
          <h3 className="font-bold border-l-4 border-brand pl-2">{t("settings.appearance")}</h3>
          <ThemeSelect />
        </div>
        <div className="w-full flex flex-col gap-3">
          <h3 className="font-bold border-l-4 border-brand pl-2">{t("settings.language")}</h3>
          <LanguageSelect />
        </div>
        {isDesktop && (
          <div className="w-full flex flex-col gap-3">
            <h3 className="font-bold border-l-4 border-brand pl-2">{t("settings.updates")}</h3>
            <div className="flex flex-col gap-3 border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-bold text-primary">
                  {t("updater.currentVersion", {
                    version: currentAppVersion ?? "...",
                  })}
                </span>

                {availableUpdate ? (
                  <span className="text-xs font-semibold text-brand">
                    {t("updater.updateAvailableStatus", {
                      version: availableUpdate.version,
                    })}
                  </span>
                ) : updaterStatus === "checking" ? (
                  <span className="text-xs text-muted">{t("updater.checking")}</span>
                ) : updaterStatus === "up-to-date" ? (
                  <span className="flex items-center gap-1.5 text-xs text-success">
                    <CheckCircle2 size={14} className="shrink-0" />
                    {t("updater.upToDate")}
                  </span>
                ) : updaterStatus === "error" && updaterErrorSource === "check" ? (
                  <div className="flex flex-col gap-1">
                    <span className="flex items-center gap-1.5 text-xs text-danger">
                      <AlertCircle size={14} className="shrink-0" />
                      {t("updater.checkError")}
                    </span>
                    <button
                      type="button"
                      onClick={openReleasesPage}
                      className="flex w-fit cursor-pointer items-center gap-1 text-xs font-medium text-secondary underline underline-offset-2 hover:text-primary"
                    >
                      <ExternalLink size={12} />
                      {t("updater.downloadFromGithub")}
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-muted">{t("updater.checkHint")}</span>
                )}
              </div>

              {availableUpdate ? (
                <button
                  type="button"
                  onClick={openUpdateModal}
                  className="flex shrink-0 cursor-pointer items-center justify-center gap-2 border border-[#5C8FFF] bg-brand px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-brand/90 active:bg-brand/95"
                >
                  <Download size={15} />
                  {t("updater.updateToVersion", {
                    version: availableUpdate.version,
                  })}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={updaterStatus === "checking"}
                  onClick={() =>
                    void checkForUpdates({
                      silent: false,
                      openModalIfAvailable: true,
                    })
                  }
                  className="flex shrink-0 cursor-pointer items-center justify-center gap-2 border border-line-strong bg-surface-raised px-4 py-2.5 text-xs font-bold text-primary transition-colors hover:bg-surface-active disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw
                    size={15}
                    className={updaterStatus === "checking" ? "animate-spin" : ""}
                  />
                  {updaterStatus === "checking"
                    ? t("updater.checking")
                    : t("updater.checkForUpdates")}
                </button>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-2 w-full">
          <div className="relative flex flex-col w-full gap-2">
            <div className="flex items-center justify-between">
              <h3 className="font-bold border-l-4 border-brand pl-2">{t("settings.autoSave")}</h3>
              <AnimatePresence>
                {isSaved && (
                  <motion.span
                    role="status"
                    initial={{ opacity: 0, y: 2 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -2 }}
                    transition={{ duration: 0.15 }}
                    className="flex items-center gap-1 text-xs font-bold text-success"
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    {t("settings.saved")}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              className={`flex items-center justify-between bg-surface border ${isOpen ? "border-line-focus" : "border-line"} h-[45px] w-full px-3 cursor-pointer transition-colors`}
            >
              <span>{getAutoSaveTitle(AUTO_SAVE_INTERVAL_OPTIONS[selectedOptionId]?.value, t)}</span>
              <ChevronDown
                size={18}
                className={`text-muted transition-transform ${isOpen ? "rotate-180" : ""}`}
              />
            </button>
            {isOpen && (
              <div className="absolute top-[70px] left-0 w-full bg-surface border border-line-strong z-50 shadow-2xl max-h-[200px] overflow-y-auto">
                {AUTO_SAVE_INTERVAL_OPTIONS.map((option, index) => (
                  <div
                    key={option.value}
                    onClick={() => {
                      void handleSelectAutoSave(index);
                    }}
                    className="flex items-center justify-between px-4 py-2 hover:bg-surface-raised cursor-pointer text-sm text-secondary transition-colors"
                  >
                    <span>{getAutoSaveTitle(option.value, t)}</span>
                    {selectedOptionId === index && (
                      <Check size={16} className="text-brand" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="w-full flex flex-col gap-3">
          <h3 className="font-bold border-l-4 border-brand pl-2">{t("settings.masterPasswordSection")}</h3>
          <div className="flex flex-col gap-3 border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-bold text-primary">
                {t("settings.changePasswordTitle")}
              </span>
              {changePasswordSuccess && !isChangePasswordOpen ? (
                <motion.span
                  role="status"
                  initial={{ opacity: 0, y: -2 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center gap-1.5 text-xs font-semibold text-success"
                >
                  <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
                  {t("settings.passwordUpdatedSuccess")}
                </motion.span>
              ) : (
                <span className="text-xs text-muted">
                  {t("settings.changePasswordHint")}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorContent(null);
                setChangePasswordSuccess(false);
                setIsChangePasswordOpen(true);
              }}
              className="flex shrink-0 cursor-pointer items-center justify-center gap-2 border border-line-strong bg-surface-raised px-4 py-2.5 text-xs font-bold text-primary transition-colors hover:bg-surface-active"
            >
              {t("settings.changePasswordButton")}
            </button>
          </div>
        </div>
        <div className="w-full flex flex-col gap-2">
          <h3 className="font-bold border-l-4 border-brand pl-2">{t("settings.exportImport")}</h3>
          <div className="flex gap-2">
            <motion.button
              whileTap={{ scale: 0.97 }}
              className="bg-surface border border-line font-medium cursor-pointer py-5 flex-1 flex items-center justify-center gap-2 hover:border-line-strong hover:bg-surface-raised active:bg-surface-active select-none"
              onClick={onExport}
            >
              <Download /> {t("settings.export")}
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.97 }}
              className="bg-surface border border-line font-medium cursor-pointer py-5 flex-1 flex items-center justify-center gap-2 hover:border-line-strong hover:bg-surface-raised active:bg-surface-active select-none"
              onClick={() => setImportVaultStep(true)}
            >
              <Upload /> {t("settings.import")}
            </motion.button>
          </div>
          {importVaultStep && (
            <Step
              setImportVaultStep={setImportVaultStep}
              title={t("settings.replaceVaultTitle")}
              onClickGrayButton={() => setImportVaultStep(false)}
              onClickBlueButton={async () => {
                setImportVaultStep(false);
                await onImport();
              }}
            >
              {t("settings.replaceVaultLead")}<strong className="text-danger">{t("settings.overwriteData")}</strong>{t("settings.replaceVaultTail")}
            </Step>

          )}
        </div>
        <div className="flex flex-col w-full gap-2">
          <h3 className="font-bold border-l-4 border-red-alert pl-2">{t("settings.deleteVault")}</h3>
          <Button
            iconsSize={18}
            icon={Trash2}
            onClick={() => {
              setDeleteVaultStep(true);
            }}
            color="border-red-alert text-red-alert hover:bg-red-alert w-fit m-auto"
            label={t("settings.delete")}
          />
          {deleteVaultStep && (
            <Step
              setImportVaultStep={setDeleteVaultStep}
              title={t("settings.deleteVaultTitle")}
              onClickGrayButton={() => setDeleteVaultStep(false)}
              onClickBlueButton={() => {
                setDeleteVaultStep(false);
                setIsDelete(true);
                setIsModalOpen(true);
              }}
            >
              {t("settings.deleteVaultLead")}<strong className="text-danger">{t("settings.deletePermanentlyText")}</strong>{t("settings.deleteVaultTail")}
            </Step>
          )}
        </div>
      </div>
      {isModalOpen && (
        <div className="absolute top-0 left-0 w-screen h-screen backdrop-blur-xs bg-black/75 flex items-center justify-center"
          onMouseDown={(e) => {
            isMouseDownOnBackdrop.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && isMouseDownOnBackdrop.current) {
              setIsModalOpen(false);
              setIsImportPasswordOpen(false);
              setIsDelete(false);
              setPasswordImport("");
              setPasswordDelete("");
              setErrorContent(null);
              setTempEncryptedVault(null);
            }
            isMouseDownOnBackdrop.current = false;
          }}>
          {isLoading && (
            <Loading text={t("settings.openingImportedVault")} />
          )}
          {!isLoading && isImportPasswordOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex flex-col max-w-90 w-full items-center gap-2">
              <p className="font-medium whitespace-nowrap">{t("settings.importPassword")}</p>
              <Input
                autoFocus={true}
                isPasswordIcon={true}
                value={passwordImport}
                onChange={(val) => {
                  setPasswordImport(val);
                  if (errorContent) setErrorContent(null);
                }}
                errorContent={errorContent}
              />
              <div className="flex w-full gap-2">
                <GrayButton
                  text={t("settings.back")}
                  className="flex-1 py-2.5"
                  onClick={() => {
                    setIsModalOpen(false);
                    setIsImportPasswordOpen(false);
                    setIsLoading(false);
                    setPasswordImport("");
                    setErrorContent(null);
                    setTempEncryptedVault(null);
                  }}
                />
                <BlueButton
                  className="flex-1"
                  text={t("settings.finish")}
                  onClick={async () => {
                    await handleConfirmar();
                  }}
                />
              </div>
            </div>
          )}
          {!isLoading && isDelete && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex flex-col max-w-90 w-full items-center gap-2">
              <p className="font-medium whitespace-nowrap text-zinc-100">{t("settings.deletePassword")}</p>
              <Input
                autoFocus={true}
                isPasswordIcon={true}
                value={passwordDelete}
                onChange={(val) => {
                  setPasswordDelete(val);
                  if (errorContent) setErrorContent(null);
                }}
                errorContent={errorContent}
              />
              <div className="flex w-full gap-2">
                <GrayButton
                  text={t("settings.back")}
                  className="flex-1 py-2.5"
                  onClick={() => {
                    setIsModalOpen(false);
                    setIsDelete(false);
                    setPasswordDelete("");
                    setErrorContent(null);
                  }}
                />
                <BlueButton
                  className="flex-1 bg-red-alert hover:bg-red-alert/90 active:bg-red-alert/95 border-none"
                  text={t("settings.delete")}
                  onClick={async () => {
                    await handleDelete();
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}
      {isChangePasswordOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeChangePasswordModal();
          }}
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="change-master-password-title"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.15 }}
            className="w-full max-w-lg border border-line-strong bg-surface p-5 text-primary shadow-2xl sm:p-6"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center border border-brand bg-brand text-white shadow-sm">
                <KeyRound size={21} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="change-master-password-title" className="text-lg font-bold">
                  {t("settings.changePasswordTitle")}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-secondary">
                  {t("settings.changePasswordModalDescription")}
                </p>
              </div>
              <button
                type="button"
                aria-label={t("settings.cancel")}
                disabled={isChangingPassword}
                onClick={closeChangePasswordModal}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center border border-line bg-surface-raised text-secondary transition-colors hover:bg-surface-active hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {isChangingPassword ? (
              <motion.div
                role="status"
                aria-live="polite"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="my-8 flex flex-col items-center justify-center gap-3 py-4"
              >
                <img
                  src="/loading.webp"
                  className="h-14 w-14 object-contain"
                  alt=""
                />
                <p className="text-sm font-bold text-secondary">
                  {t("settings.savingNewPassword")}
                </p>
              </motion.div>
            ) : changePasswordSuccess ? (
              <motion.div
                role="status"
                aria-live="polite"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="my-8 flex flex-col items-center justify-center gap-2.5 py-4 text-center"
              >
                <motion.div
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 320, damping: 20 }}
                  className="flex h-12 w-12 items-center justify-center border border-success/40 bg-success/10 text-success"
                >
                  <CheckCircle2 size={26} aria-hidden="true" />
                </motion.div>
                <p className="text-sm font-bold text-success">
                  {t("settings.passwordUpdatedSuccess")}
                </p>
              </motion.div>
            ) : (
              <>
                <div className="mt-5 flex w-full flex-col gap-3">
                  <div className="w-full">
                    <p className="text-sm font-bold mb-[-1px]">{t("settings.currentPasswordLabel")}</p>
                    <Input
                      autoFocus={true}
                      isPasswordIcon={true}
                      value={currentPassword}
                      onChange={(val) => {
                        setCurrentPassword(val);
                        if (errorContent) setErrorContent(null);
                      }}
                    />
                  </div>
                  <div className="w-full">
                    <p className="text-sm font-bold mb-[-1px]">{t("settings.newPasswordLabel")}</p>
                    <Input
                      isPasswordIcon={true}
                      value={newPassword}
                      onChange={(val) => {
                        setNewPassword(val);
                        if (errorContent) setErrorContent(null);
                      }}
                    />
                  </div>
                  <div className="w-full">
                    <p className="text-sm font-bold mb-[-1px]">{t("settings.confirmNewPasswordLabel")}</p>
                    <Input
                      isPasswordIcon={true}
                      value={confirmNewPassword}
                      onChange={(val) => {
                        setConfirmNewPassword(val);
                        if (errorContent) setErrorContent(null);
                      }}
                      errorContent={
                        confirmNewPassword.trim() !== "" && newPassword !== confirmNewPassword
                          ? t("settings.passwordsDoNotMatch")
                          : null
                      }
                    />
                  </div>
                </div>

                {errorContent && (
                  <p role="alert" className="mt-3 text-sm text-danger">
                    {errorContent}
                  </p>
                )}

                <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <GrayButton
                    text={t("settings.cancel")}
                    onClick={closeChangePasswordModal}
                    className="w-full px-4 py-2.5 sm:w-fit"
                  />
                  <BlueButton
                    text={t("settings.saveNewPassword")}
                    onClick={() => void handleChangePassword()}
                    className="w-full px-4 py-2.5 sm:w-fit"
                  />
                </div>
              </>
            )}
          </motion.section>
        </div>
      )}
    </section>
  );
};
