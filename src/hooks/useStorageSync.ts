import { useCallback } from "react";
import type { EncryptedVault } from "@/utils/vault";
import { useCloudStore } from "@/hooks/useCloudStore";
import { useGoogleDrive } from "./providers/google/useGoogleDrive";
import { useLocalFile } from "./providers/local/useLocalFile";
import type { StorageProvider, VaultStorage } from "./types";
import { useGitRepository } from "./providers/git/useGitRepository";
import { isTauri } from "@tauri-apps/api/core";

export const useStorageSync = () => {
  const provider = useCloudStore((state) => state.activeProvider);
  const setProvider = useCloudStore((state) => state.setActiveProvider);

  const googleStorage = isTauri() ? null : useGoogleDrive();
  const localStorage = useLocalFile();
  const gitStorage = useGitRepository();


  const getStorage = useCallback((targetProvider?: StorageProvider): VaultStorage | null => {
    const active = targetProvider ?? provider;
    switch (active) {
      case "google":
        return googleStorage;
      case "local":
        return localStorage;
      case "git":
        return gitStorage;
      default:
        return null;
    }
  }, [provider, googleStorage, localStorage, gitStorage]);

  const connect = useCallback(
    async (targetProvider: StorageProvider): Promise<boolean> => {
      if (targetProvider === "google") {
        if (isTauri() || !googleStorage) return false;

        const result = await googleStorage.session.connect();

        if (!result) return false;

        setProvider(targetProvider);
        return true;
      }

      if (targetProvider === "git") {
        const isRepository = await gitStorage.isRepo?.();

        if (!isRepository) {
          return false;
        }

        setProvider(targetProvider);
        return true;
      }

      if (targetProvider === "ssh") {
        const isRepository = await gitStorage.isRepo?.();
      }

      const { vaultPath } = useCloudStore.getState();

      if (!vaultPath) {
        return false;
      }

      setProvider(targetProvider);
      return true;
    },
    [gitStorage, googleStorage, setProvider],
  );

  const refresh = useCallback(async () => {
    if (provider !== "google" && !isTauri()) {
      return null;
    }

    return googleStorage!.session.refresh();
  }, [provider, googleStorage]);

  const disconnect = useCallback(() => {
    if (provider === "google" && !isTauri()) {
      googleStorage!.session.disconnect();
    }
    useCloudStore.getState().clearSession();
  }, [provider, googleStorage]);

  const exists = useCallback(async () => {
    return getStorage()?.exists() ?? null;
  }, [getStorage]);

  const download = useCallback(async () => {
    const storage = getStorage();

    if (!storage) {
      throw new Error("Nenhum storage foi selecionado.");
    }

    return storage.download();
  }, [getStorage]);

  const upload = useCallback(
    async (vault: EncryptedVault) => {
      const storage = getStorage();

      if (!storage) {
        throw new Error("Nenhum storage foi selecionado.");
      }

      return storage.upload(vault);
    },
    [getStorage],
  );

  const remove = useCallback(async () => {
    const storage = getStorage();

    if (!storage) {
      throw new Error("Nenhum storage foi selecionado.");
    }

    await storage.delete();
  }, [getStorage]);

  return {
    provider,
    setProvider,
    connect,
    refresh,
    disconnect,
    exists,
    download,
    upload,
    remove,
  };
};
