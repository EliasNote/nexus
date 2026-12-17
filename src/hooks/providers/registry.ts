import { GitFork, HardDrive, Server, type LucideIcon } from "lucide-react";
import { gitStorage } from "./git/gitStorage";
import { googleDriveStorage } from "./google/useGoogleDrive";
import { localFileStorage } from "./local/localFileStorage";
import { sshStorage } from "./ssh/sshSync";
import type { VaultStorage } from "../types";

export type ProviderReadinessState = {
  isConfigLoaded: boolean;
  isTokenValid: boolean;
  vaultPath: string | null;
};

type ProviderDefinition = {
  id: string;
  titleKey: `cloud.${string}.title`;
  subtitleKey: `cloud.${string}.subtitle`;
  type: readonly ("web" | "desktop")[];
  icon: LucideIcon;
  storage: VaultStorage;
  canContinue: (state: ProviderReadinessState) => boolean;
  persistedByPath?: true;
};

const hasLocalVaultPath = ({
  isConfigLoaded,
  vaultPath,
}: ProviderReadinessState) => isConfigLoaded && vaultPath !== null;

export const STORAGE_PROVIDERS = {
  local: {
    id: "local",
    titleKey: "cloud.local.title",
    subtitleKey: "cloud.local.subtitle",
    type: ["desktop"],
    icon: HardDrive,
    storage: localFileStorage,
    canContinue: hasLocalVaultPath,
    persistedByPath: true,
  },
  git: {
    id: "git",
    titleKey: "cloud.git.title",
    subtitleKey: "cloud.git.subtitle",
    type: ["desktop"],
    icon: GitFork,
    storage: gitStorage,
    canContinue: hasLocalVaultPath,
    persistedByPath: true,
  },
  ssh: {
    id: "ssh",
    titleKey: "cloud.ssh.title",
    subtitleKey: "cloud.ssh.subtitle",
    type: ["desktop"],
    icon: Server,
    storage: sshStorage,
    canContinue: ({ isConfigLoaded }) => isConfigLoaded,
    persistedByPath: true,
  },
  google: {
    id: "google",
    titleKey: "cloud.google.title",
    subtitleKey: "cloud.google.subtitle",
    type: ["web"],
    icon: Server,
    storage: googleDriveStorage,
    canContinue: ({ isTokenValid }) => isTokenValid,
  },
} as const satisfies Record<string, ProviderDefinition>;

export type PersistedStorageProvider = {
  [Provider in keyof typeof STORAGE_PROVIDERS]: (typeof STORAGE_PROVIDERS)[Provider] extends {
    persistedByPath: true;
  }
    ? Provider
    : never;
}[keyof typeof STORAGE_PROVIDERS];
