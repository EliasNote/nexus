import type { Vault, EncryptedData } from "@/utils/vault";

export const getInitialVault = async (directories: EncryptedData, credentials: { [uuid: string]: EncryptedData }, autoSaveInterval?: number): Promise<Vault> => {
  return {
    autoSaveInterval: autoSaveInterval ?? 60000,
    directories: directories,
    credentials: credentials,
  };
};
