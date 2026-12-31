import { ThemeSelect } from "@/components/ThemeSelect";
import { getCryptoService, useCloudStore } from "@/hooks/useCloudStore";
import { AUTO_SAVE_INTERVAL_OPTIONS } from "@/utils/constants";
import { Check, ChevronDown, Download, Save, Settings, Trash2, Upload } from "lucide-react";
import { save, open } from "@tauri-apps/plugin-dialog";
import { useState, useRef } from "react";
import { Button } from "../Credential/components/Header/components/Button";
import type { EncryptedVault, VaultSummarizedData } from "@/utils/vault";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { isTauri } from "@tauri-apps/api/core";
import { useStorageSync } from "@/hooks/useStorageSync";
import { Input } from "../Credential/components/Input";
import { motion } from "motion/react";
import { BlueButton } from "@/pages/Home/components/BlueButton";
import { GrayButton } from "@/pages/Home/components/GrayButton";
import { Loading } from "@/components/Loading";
import { Step } from "./components/Step";
import { logger } from "@/utils/logger";
import { useTranslation } from "react-i18next";
import { LanguageSelect } from "@/components/LanguageSelect";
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
  const { summaryVault, setSummaryVault, vault, setVault, setIsPendingSync, encryptedVault, setEncryptedVault } = useCloudStore.getState();
  const { remove, disconnect } = useStorageSync();
  const [isOpen, setIsOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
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
  const isMouseDownOnBackdrop = useRef(false);

  const toggleOption = (id: number) => setSelectedOptionId(id);
  const onSave = async () => {
    logger.debug("Iniciando atualizacao do intervalo de salvamento");
    setIsSaving(true);
    const selectedOption = AUTO_SAVE_INTERVAL_OPTIONS[selectedOptionId];
    const updatedSummaryVault: VaultSummarizedData = { ...summaryVault!, autoSaveInterval: selectedOption.value };
    setSummaryVault(updatedSummaryVault);
    setVault(await getCryptoService().updateVaultFromSummary(vault!, updatedSummaryVault))
    logger.debug("Intervalo de salvamento atualizado");
    setIsSaving(false);
    setIsPendingSync(true);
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

  return (
    <section className="flex flex-col items-center w-full p-7 text-primary">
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
        <div className="flex flex-col gap-4 w-full items-center">
          <div className="w-full">
            <div className="relative flex flex-col w-full gap-2">
              <h3 className="font-bold border-l-4 border-brand pl-2">{t("settings.autoSave")}</h3>
              <button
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
                        toggleOption(index)
                        setIsOpen(false);

                      }}
                      className="flex items-center justify-between px-4 py-2 hover:bg-surface-raised cursor-pointer text-sm text-secondary transition-colors"
                    >
                      <span>{getAutoSaveTitle(option.value, t)}</span>
                      {selectedOptionId === option.value && (
                        <Check size={16} className="text-brand" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          {isSaving ?
            <Button
              iconsSize={18}
              icon={Save}
              disabled={true}
              color="border-brand text-brand hover:bg-brand w-fit"
              label={t("settings.saving")}
            />
            :
            <Button
              iconsSize={18}
              icon={Save}
              onClick={onSave}
              color="border-brand text-brand hover:bg-brand w-fit"
              label={t("settings.save")}
            />
          }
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
    </section>
  );
};
