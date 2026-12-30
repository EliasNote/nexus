import type { SSHConfig, SshEntry, VaultStorage } from "@/hooks/types";
import { logger } from "@/utils/logger";
import type { EncryptedVault } from "@/utils/vault";
import { invoke } from '@tauri-apps/api/core';

export async function initialize (config: SSHConfig, trustedFingerprint?: string): Promise<void> {

  if (!config.host || !config.username || !config.path) {
      throw new Error("Missing required SSH configuration fields.");
  }

  try {
    await invoke("connect_ssh", {
      host: config.host,
      port: config.port,
      username: config.username,
      caminho: config.path,
      password: config.password?.trim() || null,
      keyPassphrase: config.keyPassphrase || null,
      privateKeyPath: config.privateKeyPath?.trim() || null,
      trustedFingerprint: trustedFingerprint ?? null,
    });

    logger.info("SSH connection established");
  } catch (error) {
    logger.error("Erro no login SSH", error);
    throw error;
  }
};

export async function listSshDir(path: string): Promise<SshEntry[]> {
  try {
    return await invoke("ssh_list_dir", { path: path });
  } catch (e) {
    logger.error("Erro no SSH ao listar os arquivos e diretórios", e);
    throw e;
  }
}

export async function setSshPath(path: string): Promise<void> {
  try {
    return await invoke("ssh_set_path", { path: path });
  } catch (e) {
    logger.error("Erro ao definir path no SSH", e);
    throw e;
  }
}

export async function getSshHomeDir(): Promise<string | null> {
  try {
    return await invoke("ssh_home_dir");
  } catch (e) {
    logger.error("Erro ao solicitar diretório base no SSH", e);
    throw e;
  }
}

async function resolveVaultFilename(): Promise<string | null> {
  for (const filename of ["vault.json", "nexus-vault.json"]) {
    if (await invoke<boolean>("ssh_file_exists", { filename })) return filename;
  }
  return null;
}

export const sshStorage: VaultStorage = {
  async download (): Promise<EncryptedVault> {
    try {
      const filename = await resolveVaultFilename();
      if (!filename) throw new Error("Nenhum cofre foi encontrado na pasta SSH configurada.");
      const result = await invoke("ssh_read_file", { filename });
      logger.info("SSH download result:", result);
      return JSON.parse(result as string) as EncryptedVault;
    } catch (error) {
      logger.error("Erro no download SSH", error);
      throw error;
    }
  },

  async upload (vault: EncryptedVault): Promise<void> {
    try {
      const filename = await resolveVaultFilename() ?? "vault.json";
      await invoke("ssh_write_file", { filename, content: JSON.stringify(vault) });
      logger.info("SSH upload completed");
    } catch (error) {
      logger.error("Erro no upload SSH", error);
      throw error;
    }
  },

  async exists (): Promise<boolean> {
    try {
      return (await resolveVaultFilename()) !== null;
    } catch (error) {
      logger.error("Erro no exists SSH", error);
      throw error;
    }
  },

  async delete (filename: string = "vault.json"): Promise<void> {
    try {
      if (filename === "vault.json") filename = await resolveVaultFilename() ?? filename;
      await invoke("ssh_delete_file", { filename });
      logger.info("SSH file deleted:", filename);
    } catch (error) {
      logger.error("Erro no delete SSH", error);
      throw error;
    }
  }
}
