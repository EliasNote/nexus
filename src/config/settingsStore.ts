import type { LazyStore } from "@tauri-apps/plugin-store";
import type { PersistedStorageProvider } from "@/hooks/providers/registry";
import type { SSHConfig } from "@/hooks/types";
import type { ThemePreference } from "@/config/themeStore";
import type { AppLanguage } from "@/i18n";

let storePromise: Promise<LazyStore> | null = null;

function getStore(): Promise<LazyStore> {
  storePromise ??= import("@tauri-apps/plugin-store").then(
    ({ LazyStore }) => new LazyStore("settings.json"),
  );
  return storePromise;
}

export type SavedSettings = {
  provider: PersistedStorageProvider;
  vaultPath?: string;
  config?: SSHConfig;
  theme?: ThemePreference;
  language?: AppLanguage;
};

export type SavedPreferences = {
  theme?: ThemePreference;
  language?: AppLanguage;
};

function normalizePort(port: string): string {
  const trimmed = port.trim();
  if (!/^\d+$/.test(trimmed)) return trimmed;
  const parsed = Number(trimmed);
  return parsed >= 1 && parsed <= 65535 ? String(parsed) : trimmed;
}

export async function saveSettings(
  provider: PersistedStorageProvider,
  vaultPath: string | null,
  config: SSHConfig | null,
): Promise<void> {
  const store = await getStore();
  const previousProvider = await store.get<SavedSettings["provider"]>("provider");
  const previousConfig = await store.get<SSHConfig>("config");
  const identityChanged = Boolean(
    previousConfig &&
      config &&
      (previousConfig.host.trim().toLowerCase() !== config.host.trim().toLowerCase() ||
        normalizePort(previousConfig.port) !== normalizePort(config.port) ||
        previousConfig.username.trim() !== config.username.trim()),
  );
  if (previousProvider === "ssh") {
    const { invoke } = await import("@tauri-apps/api/core");
    if (provider !== "ssh") {
      await invoke("disconnect_ssh").catch(() => {});
    }
    if (previousConfig && (provider !== "ssh" || identityChanged)) {
      for (const kind of ["password", "key-passphrase"]) {
        await invoke("delete_ssh_secret", {
          host: previousConfig.host,
          port: previousConfig.port,
          username: previousConfig.username,
          kind,
        });
      }
    }
  }
  if (vaultPath) await store.set("vaultPath", vaultPath);
  await store.set("provider", provider);
  if (config) {
    const safeConfig: SSHConfig = {
      host: config.host,
      port: config.port,
      username: config.username,
      path: config.path,
      ...(config.privateKeyPath ? { privateKeyPath: config.privateKeyPath } : {}),
    };
    await store.set("config", safeConfig);
  }
  await store.save();
}

export async function saveThemeSetting(theme: ThemePreference): Promise<void> {
  const store = await getStore();
  await store.set("theme", theme);
  await store.save();
}

export async function saveLanguageSetting(language: AppLanguage): Promise<void> {
  const store = await getStore();
  await store.set("language", language);
  await store.save();
}

export async function loadPreferences(): Promise<SavedPreferences> {
  const store = await getStore();
  const rawTheme = await store.get<string>("theme");
  const rawLanguage = await store.get<string>("language");

  const theme: ThemePreference | undefined =
    rawTheme === "light" || rawTheme === "dark" || rawTheme === "system"
      ? rawTheme
      : undefined;
  const language: AppLanguage | undefined =
    rawLanguage === "pt-BR" || rawLanguage === "en-US"
      ? rawLanguage
      : undefined;

  return {
    ...(theme ? { theme } : {}),
    ...(language ? { language } : {}),
  };
}

export async function loadSettings(): Promise<SavedSettings | null> {
  const store = await getStore();
  const vaultPath = await store.get<string>("vaultPath");
  const provider = await store.get<SavedSettings["provider"]>("provider");
  const config = await store.get<SSHConfig>("config");
  const preferences = await loadPreferences();

  if (!provider) return null;

  // SSH e Google não precisam de vaultPath
  const needsVaultPath = provider === "local" || provider === "git";
  if (needsVaultPath && !vaultPath) return null;

  return {
    vaultPath: vaultPath || undefined,
    provider,
    config,
    ...preferences,
  };
}
