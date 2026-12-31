import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, ArrowUpCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useUpdaterStore } from "@/hooks/useAppUpdater";
import { useCloudStore } from "@/hooks/useCloudStore";
import { NexusLogo } from "@/components/NexusLogo";
import { useSaveNow } from "@/hooks/useSave";
import { useStorageSync } from "@/hooks/useStorageSync";
import { logger } from "@/utils/logger";

export function TitleBar() {
  const { t } = useTranslation();
  const appWindow = useMemo(() => getCurrentWindow(), []);

  const isPendingSync = useCloudStore((state) => state.isPendingSync);
  const hasVault = useCloudStore((state) => state.vault !== null);
  const availableUpdate = useUpdaterStore((state) => state.availableUpdate);
  const updaterStatus = useUpdaterStore((state) => state.status);
  const openUpdateModal = useUpdaterStore((state) => state.openModal);
  const isUpdatingInBackground =
    updaterStatus === "downloading" ||
    updaterStatus === "syncing" ||
    updaterStatus === "installing";

  const saveNow = useSaveNow();
  const { disconnect } = useStorageSync();

  const [isMaximized, setIsMaximized] = useState(false);
  const [isFocused, setIsFocused] = useState(true);
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [isClosingSync, setIsClosingSync] = useState(false);
  const [closeSyncSuccess, setCloseSyncSuccess] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  const allowCloseRef = useRef(false);

  const performImmediateClose = useCallback(async () => {
    allowCloseRef.current = true;
    try {
      await disconnect();
    } catch (error) {
      logger.error("Erro ao desconectar antes de fechar janela", error);
    }
    try {
      await appWindow.destroy();
    } catch {
      await appWindow.close();
    }
  }, [appWindow, disconnect]);

  useEffect(() => {
    let mounted = true;
    let unlistenResize: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;
    let unlistenClose: (() => void) | undefined;

    Promise.all([appWindow.isMaximized(), appWindow.isFocused()])
      .then(([maximized, focused]) => {
        if (mounted) {
          setIsMaximized(maximized);
          setIsFocused(focused);
        }
      })
      .catch(() => {});

    appWindow
      .onResized(async () => {
        try {
          const maximized = await appWindow.isMaximized();
          if (mounted) setIsMaximized(maximized);
        } catch {
          // Ignora falhas transitórias durante redimensionamento
        }
      })
      .then((fn) => {
        if (mounted) unlistenResize = fn;
        else fn();
      });

    appWindow
      .onFocusChanged(({ payload: focused }) => {
        if (mounted) setIsFocused(focused);
      })
      .then((fn) => {
        if (mounted) unlistenFocus = fn;
        else fn();
      });

    appWindow
      .onCloseRequested(async (event) => {
        if (allowCloseRef.current) return;

        const state = useCloudStore.getState();
        if (state.vault && (state.isPendingSync || state.isSaving)) {
          event.preventDefault();
          if (mounted) {
            setCloseError(null);
            setIsCloseModalOpen(true);
          }
          return;
        }

        try {
          await disconnect();
        } catch (error) {
          logger.error("Erro ao desconectar no fechamento da janela", error);
        }
      })
      .then((fn) => {
        if (mounted) unlistenClose = fn;
        else fn();
      });

    return () => {
      mounted = false;
      unlistenResize?.();
      unlistenFocus?.();
      unlistenClose?.();
    };
  }, [appWindow, disconnect]);

  const handleCloseClick = async () => {
    const state = useCloudStore.getState();
    if (state.vault && (state.isPendingSync || state.isSaving)) {
      setCloseError(null);
      setIsCloseModalOpen(true);
      return;
    }

    await performImmediateClose();
  };

  const handleSaveAndClose = async () => {
    setIsClosingSync(true);
    setCloseSyncSuccess(false);
    setCloseError(null);

    try {
      while (useCloudStore.getState().isSaving) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      if (useCloudStore.getState().isPendingSync) {
        await saveNow();
      }

      if (useCloudStore.getState().isPendingSync) {
        throw new Error(t("window.saveError"));
      }

      setCloseSyncSuccess(true);
      await new Promise((resolve) => setTimeout(resolve, 450));
      await performImmediateClose();
    } catch (error) {
      logger.error("Falha ao sincronizar antes de fechar janela", error);
      setIsClosingSync(false);
      setCloseSyncSuccess(false);
      setCloseError(t("window.saveError"));
    }
  };

  const maximizeLabel = isMaximized ? t("window.restore") : t("window.maximize");

  return (
    <>
      <header className="relative z-50 flex h-8 shrink-0 select-none items-center justify-between border-b border-line bg-canvas">
        <div
          data-tauri-drag-region
          className={`flex h-full flex-1 items-center gap-2 pl-3 pr-2 transition-opacity ${
            isFocused ? "opacity-100" : "opacity-60"
          }`}
        >
          <NexusLogo
            strokeWidth={28}
            className="pointer-events-none h-4 w-4 shrink-0 text-primary"
          />

          <span className="pointer-events-none text-xs font-medium leading-none text-primary">
            Nexus
          </span>

          {hasVault && isPendingSync && (
            <span
              aria-hidden="true"
              className="pointer-events-none h-1.5 w-1.5 rounded-full bg-amber-500"
            />
          )}
        </div>

        <div className="flex h-full items-center">
          {availableUpdate && (
            <button
              type="button"
              onClick={openUpdateModal}
              title={t("updater.titleBarTooltip", { version: availableUpdate.version })}
              aria-label={t("updater.titleBarTooltip", { version: availableUpdate.version })}
              className="mr-1.5 flex h-5 cursor-pointer items-center gap-1 border border-brand/40 bg-brand/15 px-2 text-[11px] font-bold leading-none text-brand transition-colors hover:border-brand hover:bg-brand hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
            >
              {isUpdatingInBackground ? (
                <RefreshCw size={11} className="shrink-0 animate-spin" />
              ) : (
                <ArrowUpCircle size={12} className="shrink-0" />
              )}
              <span>v{availableUpdate.version}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => appWindow.minimize()}
            title={t("window.minimize")}
            aria-label={t("window.minimize")}
            className="flex h-full w-[46px] cursor-pointer items-center justify-center text-primary/80 transition-colors duration-75 hover:bg-surface-raised hover:text-primary active:bg-surface-active focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 10 10"
              fill="none"
              shapeRendering="crispEdges"
              aria-hidden="true"
            >
              <path d="M0 5H10" stroke="currentColor" strokeWidth="1" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => appWindow.toggleMaximize()}
            title={maximizeLabel}
            aria-label={maximizeLabel}
            className="flex h-full w-[46px] cursor-pointer items-center justify-center text-primary/80 transition-colors duration-75 hover:bg-surface-raised hover:text-primary active:bg-surface-active focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand"
          >
            {isMaximized ? (
              <svg
                width="10"
                height="10"
                viewBox="0 0 10 10"
                fill="none"
                shapeRendering="crispEdges"
                aria-hidden="true"
              >
                <path d="M2.5 2.5V0.5H9.5V7.5H7.5" stroke="currentColor" strokeWidth="1" />
                <rect x="0.5" y="2.5" width="7" height="7" stroke="currentColor" strokeWidth="1" />
              </svg>
            ) : (
              <svg
                width="10"
                height="10"
                viewBox="0 0 10 10"
                fill="none"
                shapeRendering="crispEdges"
                aria-hidden="true"
              >
                <rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" strokeWidth="1" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={handleCloseClick}
            title={t("window.close")}
            aria-label={t("window.close")}
            className="flex h-full w-[46px] cursor-pointer items-center justify-center text-primary/80 transition-colors duration-75 hover:bg-[#e81123] hover:text-white active:bg-[#c50f1f] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#e81123]"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M0.5 0.5L9.5 9.5M9.5 0.5L0.5 9.5" stroke="currentColor" strokeWidth="1.1" />
            </svg>
          </button>
        </div>
      </header>

      <AnimatePresence>
        {isCloseModalOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm"
              onClick={() => !isClosingSync && setIsCloseModalOpen(false)}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -12 }}
              transition={{ duration: 0.15 }}
              className="pointer-events-none fixed inset-0 z-[101] flex items-center justify-center"
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="titlebar-close-dialog-title"
                className="pointer-events-auto mx-4 flex w-full max-w-sm flex-col gap-4 border border-line-strong bg-surface p-5 text-primary shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                {isClosingSync ? (
                  <div className="flex flex-col items-center gap-4 py-6">
                    <div className="flex items-center gap-3">
                      {closeSyncSuccess ? (
                        <CheckCircle2 size={24} className="text-success" />
                      ) : (
                        <img
                          src="/loading.webp"
                          className="h-14 w-14 object-contain"
                          alt=""
                        />
                      )}
                      <span className="font-medium text-primary">
                        {closeSyncSuccess
                          ? t("dashboard.syncSuccess")
                          : t("dashboard.syncing")}
                      </span>
                    </div>
                    <p className="text-center text-xs text-muted">
                      {closeSyncSuccess
                        ? t("dashboard.preparingToExit")
                        : t("dashboard.savingChanges")}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col gap-1">
                      <h2
                        id="titlebar-close-dialog-title"
                        className="text-base font-semibold text-primary"
                      >
                        {t("dashboard.syncBeforeExit")}
                      </h2>
                      <p className="text-sm text-muted">
                        {t("dashboard.pendingChanges")}
                      </p>
                    </div>

                    {closeError && (
                      <div className="flex items-start gap-2 border border-red-alert/40 bg-red-alert/10 p-2.5 text-xs text-danger">
                        <AlertCircle size={15} className="mt-0.5 shrink-0" />
                        <span>{closeError}</span>
                      </div>
                    )}

                    <div className="flex flex-col gap-2.5">
                      <button
                        type="button"
                        onClick={handleSaveAndClose}
                        className="w-full cursor-pointer border border-brand bg-brand px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700"
                      >
                        {t("dashboard.syncAndExit")}
                      </button>

                      <button
                        type="button"
                        onClick={performImmediateClose}
                        className="w-full cursor-pointer border border-line-focus bg-surface-active px-4 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-surface-strong"
                      >
                        {t("dashboard.exitWithoutSaving")}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setCloseError(null);
                          setIsCloseModalOpen(false);
                        }}
                        className="w-full cursor-pointer border border-line-strong px-4 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-surface-active"
                      >
                        {t("dashboard.cancel")}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
