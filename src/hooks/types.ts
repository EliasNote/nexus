import type {
  Vault,
  EncryptedVault,
  VaultSummarizedData,
} from "@/utils/vault";
import type { STORAGE_PROVIDERS } from "./providers/registry";
import type {
  SshEntry,
  SshEntryExtended,
  SshListDirResponse,
  SshFileBrowserState,
  SshFileAction,
  SshContextMenuItem,
  SshFileOperationOptions,
  SshOperationResult,
  SshFileBrowserProps,
  UseSshFsReturn,
  SshKeyboardShortcut,
  SshIconMap,
  SshConnectionStatus,
} from "./providers/ssh/sshFsTypes";

export type StorageProvider = keyof typeof STORAGE_PROVIDERS | null;

export interface AuthSession {
  isAuthenticated: boolean;
  connect(): Promise<string | null>;
  refresh(): Promise<string | null>;
  disconnect(): void;
}

export type VaultMetadata = {
  id?: string;
  revision?: string;
  name?: string;
  mimeType?: string;
};

export interface VaultStorage {
  exists(): Promise<boolean>;
  download(): Promise<EncryptedVault>;
  upload(vault: EncryptedVault): Promise<void>;
  delete(): Promise<void>;
  disconnect?(): Promise<void> | void;
}

export interface SSHConfig {
  host: string;
  port: string;
  username: string;
  path: string;
  password?: string;
  keyPassphrase?: string;
  privateKeyPath?: string;
}

export type {
  SshEntry,
  SshEntryExtended,
  SshListDirResponse,
  SshFileBrowserState,
  SshFileAction,
  SshContextMenuItem,
  SshFileOperationOptions,
  SshOperationResult,
  SshFileBrowserProps,
  UseSshFsReturn,
  SshKeyboardShortcut,
  SshIconMap,
  SshConnectionStatus,
};

export type CloudState = {
  activeProvider: StorageProvider;
  setActiveProvider: (
    provider: StorageProvider,
  ) => void;

  encryptedVault: EncryptedVault | null;
  setEncryptedVault: (encryptedVault: EncryptedVault | null) => void;

  vault: Vault | null;
  setVault: (vault: Vault | null) => void;

  vaultPath: string | null;
  setVaultPath: (vaultPath: string | null) => void;

  summaryVault: VaultSummarizedData | null;
  setSummaryVault: (
    vault: VaultSummarizedData | null,
  ) => void;

  accessToken: string | null;
  setAccessToken: (token: string | null) => void;

  expiresIn: number | null;
  setExpiresIn: (expiresIn: number | null) => void;

  isTokenValid: boolean;
  setIsTokenValid: (value: boolean) => void;

  isPendingSync: boolean;
  setIsPendingSync: (value: boolean) => void;

  isSaving: boolean;
  setIsSaving: (value: boolean) => void;

  clearSession: () => void;
};
