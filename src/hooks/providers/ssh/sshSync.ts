import { loadSettings } from "@/config/settingsStore";
import type { WslDistroInfo } from "@/hooks/providers/ssh/sshFsTypes";
import type { SSHConfig, SshEntry, VaultStorage } from "@/hooks/types";
import { useCloudStore } from "@/hooks/useCloudStore";
import { logger } from "@/utils/logger";
import type { EncryptedVault } from "@/utils/vault";
import { invoke } from "@tauri-apps/api/core";

let reconnectPromise: Promise<void> | null = null;

export async function initialize(config: SSHConfig, trustedFingerprint?: string): Promise<void> {
  if (!config.host || !config.username || !config.path) {
    throw new Error("Missing required SSH configuration fields.");
  }

  try {
    await invoke("connect_ssh", {
      host: config.host,
      port: config.port,
      username: config.username,
      caminho: config.path,
      password: config.password || null,
      keyPassphrase: config.keyPassphrase || null,
      privateKeyPath: config.privateKeyPath?.trim() || null,
      trustedFingerprint: trustedFingerprint ?? null,
    });

    logger.info("SSH connection established");
  } catch (error) {
    logger.error("Erro no login SSH", error);
    throw error;
  }
}

export async function disconnectSsh(): Promise<void> {
  try {
    await invoke("disconnect_ssh");
    logger.info("SSH connection closed");
  } catch (e) {
    logger.error("Erro ao encerrar sessão SSH", e);
    throw e;
  }
}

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

export async function getSshWslDistros(): Promise<WslDistroInfo[]> {
  try {
    return await invoke<WslDistroInfo[]>("ssh_wsl_distros");
  } catch (e) {
    logger.error("Erro ao detectar distribuições WSL no SSH", e);
    return [];
  }
}

export async function createSshDir(
  parentPath: string,
  name: string,
): Promise<string> {
  try {
    return await invoke<string>("ssh_create_dir", { parentPath, name });
  } catch (e) {
    logger.error("Erro ao criar pasta no SSH", e);
    throw e;
  }
}

export async function renameSshEntry(
  parentPath: string,
  oldName: string,
  newName: string,
): Promise<string> {
  try {
    return await invoke<string>("ssh_rename_entry", {
      parentPath,
      oldName,
      newName,
    });
  } catch (e) {
    logger.error("Erro ao renomear item no SSH", e);
    throw e;
  }
}

export async function deleteSshEntry(
  parentPath: string,
  name: string,
  isDir: boolean,
): Promise<void> {
  try {
    await invoke("ssh_delete_entry", { parentPath, name, isDir });
  } catch (e) {
    logger.error("Erro ao excluir item no SSH", e);
    throw e;
  }
}

function isNonRetryableSshError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    message.startsWith("HOST_KEY_UNKNOWN:") ||
    message.startsWith("HOST_KEY_CHANGED:") ||
    message.includes("Chave de servidor revogada") ||
    message.includes("posix-rename@openssh.com") ||
    message.includes("Não foi possível confirmar a gravação do cofre") ||
    message.includes("Nome de arquivo inválido") ||
    message.includes("Nenhum cofre foi encontrado")
  );
}

async function reconnectFromSavedSettings(): Promise<boolean> {
  if (useCloudStore.getState().activeProvider !== "ssh") {
    return false;
  }

  const settings = await loadSettings();
  if (settings?.provider !== "ssh" || !settings.config) {
    return false;
  }

  if (!reconnectPromise) {
    reconnectPromise = initialize(settings.config).finally(() => {
      reconnectPromise = null;
    });
  }

  await reconnectPromise;
  return true;
}

async function withSshReconnect<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isNonRetryableSshError(error)) {
      throw error;
    }

    let reconnected: boolean;
    try {
      reconnected = await reconnectFromSavedSettings();
    } catch (reconnectError) {
      logger.error("Falha ao reconectar sessão SSH automaticamente", reconnectError);
      if (isNonRetryableSshError(reconnectError)) {
        throw reconnectError;
      }
      throw error;
    }

    if (!reconnected) {
      throw error;
    }

    return await operation();
  }
}

async function resolveVaultFilename(): Promise<string | null> {
  for (const filename of ["nexus-vault.json", "vault.json"]) {
    if (await invoke<boolean>("ssh_file_exists", { filename })) return filename;
  }
  return null;
}

export const sshStorage: VaultStorage = {
  async download(): Promise<EncryptedVault> {
    try {
      return await withSshReconnect(async () => {
        const filename = await resolveVaultFilename();
        if (!filename) throw new Error("Nenhum cofre foi encontrado na pasta SSH configurada.");
        const result = await invoke("ssh_read_file", { filename });
        logger.info("SSH download completed:", filename);
        return JSON.parse(result as string) as EncryptedVault;
      });
    } catch (error) {
      logger.error("Erro no download SSH", error);
      throw error;
    }
  },

  async upload(vault: EncryptedVault): Promise<void> {
    try {
      await withSshReconnect(async () => {
        const filename = (await resolveVaultFilename()) ?? "nexus-vault.json";
        await invoke("ssh_write_file", { filename, content: JSON.stringify(vault) });
      });
      logger.info("SSH upload completed");
    } catch (error) {
      logger.error("Erro no upload SSH", error);
      throw error;
    }
  },

  async exists(): Promise<boolean> {
    try {
      return await withSshReconnect(async () => (await resolveVaultFilename()) !== null);
    } catch (error) {
      logger.error("Erro no exists SSH", error);
      throw error;
    }
  },

  async delete(filename: string = "nexus-vault.json"): Promise<void> {
    try {
      await withSshReconnect(async () => {
        const target = filename === "nexus-vault.json" ? ((await resolveVaultFilename()) ?? filename) : filename;
        await invoke("ssh_delete_file", { filename: target });
        logger.info("SSH file deleted:", target);
      });
    } catch (error) {
      logger.error("Erro no delete SSH", error);
      throw error;
    }
  },

  async disconnect(): Promise<void> {
    await disconnectSsh();
  },
};
