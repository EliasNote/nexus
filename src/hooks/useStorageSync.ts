import { useCallback } from "react";
import type { EncryptedVault } from "@/utils/vault";
import { useCloudStore } from "@/hooks/useCloudStore";
import { googleDriveStorage } from "./providers/google/useGoogleDrive";
import { localFileStorage } from "./providers/local/localFileStorage";
import { gitStorage } from "./providers/git/gitStorage";
import type { StorageProvider, VaultStorage } from "./types";

const STORAGE_ADAPTERS: Partial<Record<Exclude<StorageProvider, null>, VaultStorage>> = {
  google: googleDriveStorage,
  local: localFileStorage,
  git: gitStorage,
};

export const useStorageSync = () => {
  const provider = useCloudStore((state) => state.activeProvider);
  const setProvider = useCloudStore((state) => state.setActiveProvider);

  const getStorage = useCallback(
    (targetProvider?: StorageProvider): VaultStorage | null => {
      const active = targetProvider ?? provider;
      return active ? (STORAGE_ADAPTERS[active] ?? null) : null;
    },
    [provider],
  );

  const disconnect = useCallback(async () => {
    await getStorage()?.disconnect?.();
    useCloudStore.getState().clearSession();
  }, [getStorage]);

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
    disconnect,
    exists,
    download,
    upload,
    remove,
  };
};
