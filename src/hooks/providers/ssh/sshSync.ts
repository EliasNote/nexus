import type { SSHConfig } from "@/hooks/types";
import { logger } from "@/utils/logger";
import { invoke } from '@tauri-apps/api/core';

export async function initialize (config: SSHConfig): Promise<void> {

  if (!config.host || !config.username || !config.path) {
      throw new Error("Missing required SSH configuration fields.");
  }

  try {
    const result = await invoke("connect_ssh", {
      host: config.host,
      username: config.username,
      caminho: config.path,
      password: config.password?.trim() || null,
      privateKeyPath: config.privateKeyPath?.trim() || null,
    });

    logger.info("SSH connection result:", result);
  } catch (error) {
    logger.error("Erro no login Google", error);
    throw error;
  }
};