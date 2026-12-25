export const VERSION = "2.0.0";
export const CIPHER = "AES-256-GCM";
export const KDF_NAME = "Argon2id" as const;
export const KEY_ACCESS_METHODS = {
  MASTER_PASSWORD: "master_password",
  RECOVERY_KEY: "recovery_key",
} as const;

export type KeyAccessMethodType =
  (typeof KEY_ACCESS_METHODS)[keyof typeof KEY_ACCESS_METHODS]

export const CREDENTIAL_TYPES = {
  LOGIN: "login",
  CARD: "card",
  NOTE: "note",
} as const;

export type CredentialType =
  (typeof CREDENTIAL_TYPES)[keyof typeof CREDENTIAL_TYPES];

export interface Directory {
  id: string;
  name: string;
  icon?: string;
  colorHex?: string;
}

export interface AuditInfo {
  isCompromised?: boolean | null;
  isWeak?: boolean;
  reusedsIds?: string[];
  isRenewal?: boolean;
}

export interface CredentialSummary {
  id: string;
  type: CredentialType;
  title: string;
  username?: string | null | undefined;
  holderName?: string | null | undefined;
  name?: string | null | undefined;
  auditInfo?: AuditInfo | null;
  directoriesIds?: string[];
  isFavorite: boolean;
  isDeleted: boolean;
}

export interface VaultSummarizedData {
  autoSaveInterval: number;
  directories: Directory[];
  credentials: CredentialSummary[];
}

export interface CommonMetadata {
  id: string;
  title: string;
  notes?: string;
  directoriesIds?: string[];
  isFavorite: boolean;
  isDeleted: boolean;
  createdAt: string;
  lastPasswordChange?: string;
  updatedAt: string;
}

export interface LoginCredential extends CommonMetadata {
  type: typeof CREDENTIAL_TYPES.LOGIN;
  username?: string;
  password?: string;
  url?: string;
}

export interface CreditCardCredential extends CommonMetadata {
  type: typeof CREDENTIAL_TYPES.CARD;
  holderName: string;
  cardNumber: string;
  password?: string;
  expirationDate: string;
  cvv: string;
}

export interface NoteCredential extends CommonMetadata {
  type: typeof CREDENTIAL_TYPES.NOTE;
  name: string;
  password?: string;
  content: string;
}

export type Credential =
  | LoginCredential
  | CreditCardCredential
  | NoteCredential;

export interface EncryptedData {
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface Argon2idParameters {
  memory: number;
  iterations: number;
  parallelism: number;
  hashLength: number;
  outputType: "binary";
}

export interface KdfConfig {
  name: typeof KDF_NAME;
  salt: string;
  parameters: Argon2idParameters;
}

export interface KeyAccessMethod {
  type: KeyAccessMethodType;
  kdf: KdfConfig;
  encrypted_dek: EncryptedData;
}

export interface Vault {
  autoSaveInterval: number;
  directories: EncryptedData;
  credentials: {
    [uuid: string]: EncryptedData;
  };
}

export interface EncryptedVault {
  version: string;
  cipher: string;
  vault: EncryptedData;
  key_slots: KeyAccessMethod[];
}