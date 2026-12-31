import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { open as shellOpen } from "@tauri-apps/plugin-shell";
import { logger } from "@/utils/logger";

export const GITHUB_RELEASES_URL = "https://github.com/EliasNote/nexus/releases/latest";

export type UpdaterStatus =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "syncing"
  | "installing"
  | "error";

interface CheckForUpdatesOptions {
  silent?: boolean;
  openModalIfAvailable?: boolean;
}

interface UpdaterState {
  status: UpdaterStatus;
  currentVersion: string | null;
  availableUpdate: Update | null;
  isModalOpen: boolean;
  isToastOpen: boolean;
  downloadedBytes: number;
  totalBytes: number | null;
  error: string | null;
  errorSource: "check" | "install" | null;
  hasCheckedOnStartup: boolean;

  loadCurrentVersion: () => Promise<void>;
  checkForUpdates: (options?: CheckForUpdatesOptions) => Promise<Update | null>;
  installUpdate: (beforeInstall?: () => Promise<void>) => Promise<void>;
  openModal: () => void;
  dismissModal: () => void;
  dismissToast: () => void;
  openReleasesPage: () => Promise<void>;
  resetUpdaterState: () => void;
}

const BUSY_STATUSES: ReadonlySet<UpdaterStatus> = new Set([
  "checking",
  "downloading",
  "syncing",
  "installing",
]);

function isNoPublishedUpdateError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("could not fetch a valid release json from the remote") ||
    normalized.includes("was not found in the response `platforms` object") ||
    normalized.includes("were found in the response `platforms` object")
  );
}

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  status: "idle",
  currentVersion: null,
  availableUpdate: null,
  isModalOpen: false,
  isToastOpen: false,
  downloadedBytes: 0,
  totalBytes: null,
  error: null,
  errorSource: null,
  hasCheckedOnStartup: false,

  loadCurrentVersion: async () => {
    if (!isTauri() || get().currentVersion) return;
    try {
      const version = await getVersion();
      set({ currentVersion: version });
    } catch (err) {
      logger.warn("Não foi possível obter a versão atual do aplicativo", err);
    }
  },

  checkForUpdates: async (options?: CheckForUpdatesOptions) => {
    const silent = options?.silent ?? false;
    const openModalIfAvailable = options?.openModalIfAvailable ?? !silent;

    if (!isTauri()) return null;

    const currentState = get();
    if (BUSY_STATUSES.has(currentState.status)) {
      return currentState.availableUpdate;
    }

    set({
      status: "checking",
      error: null,
      errorSource: null,
      ...(silent ? { hasCheckedOnStartup: true } : {}),
    });

    try {
      if (!get().currentVersion) {
        await get().loadCurrentVersion();
      }

      const update = await check();
      const previousUpdate = get().availableUpdate;
      if (previousUpdate && previousUpdate !== update) {
        await previousUpdate.close().catch(() => {});
      }

      if (update) {
        logger.info(`Nova versão disponível: v${update.version} (atual: v${update.currentVersion})`);
        const shouldOpenModal = openModalIfAvailable || get().isModalOpen;
        set({
          availableUpdate: update,
          currentVersion: update.currentVersion || get().currentVersion,
          status: "available",
          downloadedBytes: 0,
          totalBytes: null,
          error: null,
          errorSource: null,
          isModalOpen: shouldOpenModal,
          isToastOpen: !shouldOpenModal,
        });
        return update;
      }

      logger.debug("Aplicativo já está na versão mais recente");
      set({
        availableUpdate: null,
        isModalOpen: false,
        isToastOpen: false,
        status: silent ? "idle" : "up-to-date",
        downloadedBytes: 0,
        totalBytes: null,
        error: null,
        errorSource: null,
      });
      return null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err ?? "");
      if (isNoPublishedUpdateError(message)) {
        logger.debug(
          "Nenhum manifesto latest.json publicado ou compatível disponível no momento",
          err,
        );
        set({
          status: get().availableUpdate ? "available" : silent ? "idle" : "up-to-date",
          error: null,
          errorSource: null,
        });
        return null;
      }

      if (silent) {
        logger.debug("Verificação silenciosa de atualização ignorada", err);
        set({
          status: get().availableUpdate ? "available" : "idle",
          error: null,
          errorSource: null,
        });
      } else {
        logger.warn("Falha ao verificar atualizações", err);
        set({
          status: "error",
          error: message,
          errorSource: "check",
        });
      }
      return null;
    }
  },

  installUpdate: async (beforeInstall?: () => Promise<void>) => {
    const update = get().availableUpdate;
    if (!isTauri() || !update) return;

    const currentStatus = get().status;
    if (
      currentStatus === "downloading" ||
      currentStatus === "syncing" ||
      currentStatus === "installing"
    ) {
      return;
    }

    const useModal = get().isModalOpen;

    set({
      status: "downloading",
      downloadedBytes: 0,
      totalBytes: null,
      error: null,
      errorSource: null,
      isModalOpen: useModal,
      isToastOpen: !useModal,
    });

    try {
      let downloaded = 0;
      await update.download((event: DownloadEvent) => {
        if (event.event === "Started") {
          downloaded = 0;
          set({
            totalBytes: event.data.contentLength ?? null,
            downloadedBytes: 0,
          });
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          set({ downloadedBytes: downloaded });
        }
      });

      if (beforeInstall) {
        set({ status: "syncing" });
        await beforeInstall();
      }

      set({ status: "installing" });
      await update.install();
      await relaunch();
    } catch (err) {
      logger.error("Falha ao baixar ou instalar atualização", err);
      const message = err instanceof Error ? err.message : String(err ?? "");
      set({
        status: "error",
        error: message,
        errorSource: "install",
        isModalOpen: true,
        isToastOpen: false,
      });
    }
  },

  openModal: () => {
    const state = get();
    if (!state.availableUpdate) return;
    set({
      isModalOpen: true,
      isToastOpen: false,
      ...(state.errorSource === "install"
        ? { status: "available", error: null, errorSource: null }
        : {}),
    });
  },

  dismissModal: () => {
    const status = get().status;
    if (status === "downloading" || status === "syncing" || status === "installing") {
      return;
    }
    set({
      isModalOpen: false,
      ...(get().errorSource === "install"
        ? { status: "available", error: null, errorSource: null }
        : {}),
    });
  },

  dismissToast: () => {
    const status = get().status;
    if (status === "downloading" || status === "syncing" || status === "installing") {
      return;
    }
    set({ isToastOpen: false });
  },

  openReleasesPage: async () => {
    try {
      if (isTauri()) {
        await shellOpen(GITHUB_RELEASES_URL);
        return;
      }
    } catch (err) {
      logger.error("Falha ao abrir página de releases pelo shell", err);
    }
    window.open(GITHUB_RELEASES_URL, "_blank", "noopener,noreferrer");
  },

  resetUpdaterState: () => {
    set({
      status: "idle",
      currentVersion: null,
      availableUpdate: null,
      isModalOpen: false,
      isToastOpen: false,
      downloadedBytes: 0,
      totalBytes: null,
      error: null,
      errorSource: null,
      hasCheckedOnStartup: false,
    });
  },
}));
