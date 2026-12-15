import type { SSHConfig, VaultStorage } from "@/hooks/types";
import { logger } from "@/utils/logger";
import type { EncryptedVault } from "@/utils/vault";
import { invoke } from '@tauri-apps/api/core';

export async function initialize (config: SSHConfig): Promise<void> {

  if (!config.host || !config.username || !config.path) {
      throw new Error("Missing required SSH configuration fields.");
  }

  try {
    await invoke("connect_ssh", {
      host: config.host,
      username: config.username,
      caminho: config.path,
      password: config.password?.trim() || null,
      privateKeyPath: config.privateKeyPath?.trim() || null,
    });

    logger.info("SSH connection established");
  } catch (error) {
    logger.error("Erro no login SSH", error);
    throw error;
  }
};

export const sshStorage: VaultStorage = {
  async download (): Promise<EncryptedVault> {
    try {
      const result = await invoke("ssh_read_file", { filename: "vault.json" });
      logger.info("SSH download result:", result);
      return JSON.parse(result as string) as EncryptedVault;
    } catch (error) {
      logger.error("Erro no download SSH", error);
      throw error;
    }
  },

  async upload (vault: EncryptedVault): Promise<void> {
    try {
      await invoke("ssh_write_file", { filename: "vault.json", content: JSON.stringify(vault) });
      logger.info("SSH upload completed");
    } catch (error) {
      logger.error("Erro no upload SSH", error);
      throw error;
    }
  },

  async exists (): Promise<boolean> {
    try {
      return await invoke("ssh_file_exists", { filename: "vault.json" }) as boolean;
    } catch (error) {
      logger.error("Erro no exists SSH", error);
      throw error;
    }
  },

  async delete (filename: string = "vault.json"): Promise<void> {
    try {
      await invoke("ssh_delete_file", { filename });
      logger.info("SSH file deleted:", filename);
    } catch (error) {
      logger.error("Erro no delete SSH", error);
      throw error;
    }
  }
}