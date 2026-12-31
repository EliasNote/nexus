import { useCallback, useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, ArrowRight, Download, ExternalLink, RefreshCw, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useUpdaterStore } from "@/hooks/useAppUpdater";
import { useCloudStore } from "@/hooks/useCloudStore";
import { useSaveNow } from "@/hooks/useSave";
import { useStorageSync } from "@/hooks/useStorageSync";
import { logger } from "@/utils/logger";

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal() {
  const { t } = useTranslation();
  const status = useUpdaterStore((state) => state.status);
  const currentVersion = useUpdaterStore((state) => state.currentVersion);
  const availableUpdate = useUpdaterStore((state) => state.availableUpdate);
  const isModalOpen = useUpdaterStore((state) => state.isModalOpen);
  const isToastOpen = useUpdaterStore((state) => state.isToastOpen);
  const downloadedBytes = useUpdaterStore((state) => state.downloadedBytes);
  const totalBytes = useUpdaterStore((state) => state.totalBytes);
  const error = useUpdaterStore((state) => state.error);
  const errorSource = useUpdaterStore((state) => state.errorSource);
  const hasCheckedOnStartup = useUpdaterStore((state) => state.hasCheckedOnStartup);

  const checkForUpdates = useUpdaterStore((state) => state.checkForUpdates);
  const installUpdate = useUpdaterStore((state) => state.installUpdate);
  const openModal = useUpdaterStore((state) => state.openModal);
  const dismissModal = useUpdaterStore((state) => state.dismissModal);
  const dismissToast = useUpdaterStore((state) => state.dismissToast);
  const openReleasesPage = useUpdaterStore((state) => state.openReleasesPage);

  const hasVault = useCloudStore((state) => state.vault !== null);
  const saveNow = useSaveNow();
  const { disconnect } = useStorageSync();

  useEffect(() => {
    if (!hasCheckedOnStartup) {
      void checkForUpdates({ silent: true });
    }
  }, [hasCheckedOnStartup, checkForUpdates]);

  const flushVaultBeforeInstall = useCallback(async () => {
    const state = useCloudStore.getState();
    if (state.vault) {
      while (useCloudStore.getState().isSaving) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (useCloudStore.getState().isPendingSync) {
        await saveNow();
      }
      if (useCloudStore.getState().isPendingSync) {
        throw new Error(t("window.saveError"));
      }
    }

    try {
      await disconnect();
    } catch (err) {
      logger.warn("Erro ao desconectar armazenamento antes de atualizar", err);
    }
  }, [disconnect, saveNow, t]);

  const handleInstallClick = async () => {
    await installUpdate(flushVaultBeforeInstall);
  };

  const isBusy =
    status === "downloading" || status === "syncing" || status === "installing";

  const hasKnownTotal = typeof totalBytes === "number" && totalBytes > 0;
  const progressPercent =
    status === "syncing" || status === "installing"
      ? 100
      : hasKnownTotal
        ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
        : null;

  const isToastVisible = isToastOpen && !isModalOpen && availableUpdate !== null;
  const isModalVisible = isModalOpen && availableUpdate !== null;

  return (
    <>
      <AnimatePresence>
        {isToastVisible && availableUpdate && (
          <motion.aside
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className={`fixed right-5 z-[90] flex w-[calc(100vw-2.5rem)] max-w-[340px] flex-col gap-3 border border-line-strong bg-surface p-3.5 text-primary shadow-2xl ${
              hasVault ? "bottom-28" : "bottom-5"
            }`}
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex min-w-0 items-start gap-2.5">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center border border-brand/30 bg-brand/10 text-brand">
                  <Download size={15} />
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-xs font-bold text-primary">
                    {t("updater.newVersionTitle")}
                  </span>
                  <span className="text-xs text-secondary">
                    {t("updater.toastDescription", {
                      version: availableUpdate.version,
                    })}
                  </span>
                </div>
              </div>

              {!isBusy && (
                <button
                  type="button"
                  onClick={dismissToast}
                  title={t("common.dismiss")}
                  aria-label={t("common.dismiss")}
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center text-muted transition-colors hover:bg-surface-raised hover:text-primary"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {isBusy ? (
              <div className="flex flex-col gap-1.5 border border-line bg-surface-low p-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="flex items-center gap-1.5 font-medium text-primary">
                    <RefreshCw size={12} className="animate-spin text-brand" />
                    {status === "downloading" && t("updater.downloading")}
                    {status === "syncing" && t("updater.savingBeforeRestart")}
                    {status === "installing" && t("updater.installing")}
                  </span>
                  <span className="font-mono text-muted">
                    {progressPercent !== null
                      ? `${progressPercent}%`
                      : downloadedBytes > 0
                        ? formatMegabytes(downloadedBytes)
                        : ""}
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label={t("updater.progressLabel")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progressPercent ?? undefined}
                  className="h-1.5 w-full overflow-hidden bg-surface-raised"
                >
                  {progressPercent !== null ? (
                    <div
                      className="h-full bg-brand transition-all duration-150"
                      style={{ width: `${progressPercent}%` }}
                    />
                  ) : (
                    <div className="h-full w-1/2 animate-pulse bg-brand" />
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={openModal}
                  className="cursor-pointer border border-line-strong bg-surface-raised px-3 py-1.5 text-xs font-bold text-primary transition-colors hover:bg-surface-active"
                >
                  {t("updater.viewDetails")}
                </button>
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="cursor-pointer border border-[#5C8FFF] bg-brand px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-brand/90 active:bg-brand/95"
                >
                  {t("updater.updateNow")}
                </button>
              </div>
            )}
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isModalVisible && availableUpdate && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-sm"
              onClick={() => {
                if (!isBusy) dismissModal();
              }}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -12 }}
              transition={{ duration: 0.15 }}
              className="pointer-events-none fixed inset-0 z-[101] flex items-center justify-center p-4"
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="updater-dialog-title"
                className="pointer-events-auto flex w-full max-w-md flex-col gap-4 border border-line-strong bg-surface p-6 text-primary shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-brand/30 bg-brand/10 text-brand">
                    <Download size={20} />
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <h2
                      id="updater-dialog-title"
                      className="text-base font-bold text-primary"
                    >
                      {t("updater.newVersionTitle")}
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <span className="border border-line bg-surface-low px-1.5 py-0.5 font-mono">
                        v{availableUpdate.currentVersion || currentVersion || "0.0.0"}
                      </span>
                      <ArrowRight size={12} className="text-muted" />
                      <span className="border border-brand/40 bg-brand/10 px-1.5 py-0.5 font-mono font-semibold text-brand">
                        v{availableUpdate.version}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-sm text-secondary">
                  {t("updater.newVersionDescription", {
                    version: availableUpdate.version,
                  })}
                </p>

                {availableUpdate.body && availableUpdate.body.trim().length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-bold uppercase tracking-wide text-muted">
                      {t("updater.releaseNotes")}
                    </span>
                    <div className="max-h-36 overflow-y-auto border border-line bg-surface-low p-3 text-xs leading-relaxed text-secondary whitespace-pre-wrap">
                      {availableUpdate.body.trim()}
                    </div>
                  </div>
                )}

                {isBusy && (
                  <div className="flex flex-col gap-2 border border-line bg-surface-low p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-2 font-medium text-primary">
                        <RefreshCw size={13} className="animate-spin text-brand" />
                        {status === "downloading" && t("updater.downloading")}
                        {status === "syncing" && t("updater.savingBeforeRestart")}
                        {status === "installing" && t("updater.installing")}
                      </span>
                      <span className="font-mono text-muted">
                        {progressPercent !== null
                          ? `${progressPercent}%`
                          : downloadedBytes > 0
                            ? formatMegabytes(downloadedBytes)
                            : ""}
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-label={t("updater.progressLabel")}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressPercent ?? undefined}
                      className="h-2 w-full overflow-hidden bg-surface-raised"
                    >
                      {progressPercent !== null ? (
                        <div
                          className="h-full bg-brand transition-all duration-150"
                          style={{ width: `${progressPercent}%` }}
                        />
                      ) : (
                        <div className="h-full w-1/2 animate-pulse bg-brand" />
                      )}
                    </div>

                    {status === "downloading" && downloadedBytes > 0 && (
                      <span className="text-[11px] font-mono text-muted">
                        {hasKnownTotal
                          ? `${formatMegabytes(downloadedBytes)} / ${formatMegabytes(totalBytes)}`
                          : formatMegabytes(downloadedBytes)}
                      </span>
                    )}
                  </div>
                )}

                {status === "error" && errorSource === "install" && (
                  <div className="flex flex-col gap-2 border border-red-alert/40 bg-red-alert/10 p-3 text-xs text-danger">
                    <div className="flex items-start gap-2">
                      <AlertCircle size={15} className="mt-0.5 shrink-0" />
                      <div className="flex flex-col gap-1">
                        <span className="font-semibold">{t("updater.installError")}</span>
                        {error && (
                          <span className="break-words text-[11px] opacity-85">{error}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={openReleasesPage}
                      className="flex w-fit cursor-pointer items-center gap-1.5 text-xs font-semibold text-primary underline underline-offset-2 hover:text-brand"
                    >
                      <ExternalLink size={13} />
                      {t("updater.downloadFromGithub")}
                    </button>
                  </div>
                )}

                <div className="mt-1 flex gap-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={dismissModal}
                    className="flex-1 cursor-pointer border border-line-strong bg-surface-raised px-4 py-2.5 text-sm font-bold text-primary transition-colors hover:bg-surface-active disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("updater.later")}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleInstallClick}
                    className="flex-1 cursor-pointer border border-[#5C8FFF] bg-brand px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-brand/90 active:bg-brand/95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {status === "error" && errorSource === "install"
                      ? t("updater.tryAgain")
                      : t("updater.updateNow")}
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
