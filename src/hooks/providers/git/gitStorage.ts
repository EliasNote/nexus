import { useCloudStore } from "@/hooks/useCloudStore";
import type { EncryptedVault } from "@/utils/vault";
import type { VaultStorage } from "../../types";
import { localFileStorage } from "../local/localFileStorage";
import { syncGitRepo } from "./gitSync";

function requireVaultPath(): string {
  const { vaultPath } = useCloudStore.getState();

  if (!vaultPath) {
    throw new Error("Nenhum diretório selecionado.");
  }

  return vaultPath;
}

export const gitStorage: VaultStorage = {
  async exists(): Promise<string | null> {
    const vaultExists = await localFileStorage.exists();
    return vaultExists ? "git" : null;
  },

  async download(): Promise<EncryptedVault> {
    const vaultPath = requireVaultPath();
    await syncGitRepo(vaultPath);
    return localFileStorage.download();
  },

  async upload(vault: EncryptedVault): Promise<void> {
    const vaultPath = requireVaultPath();
    await localFileStorage.upload(vault);
    await syncGitRepo(vaultPath);
  },

  async delete(): Promise<void> {
    await localFileStorage.delete();
  },
};
