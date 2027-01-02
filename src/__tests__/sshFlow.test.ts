import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCloudStore } from "@/hooks/useCloudStore";

const { invokeMock, storeData, storeMock } = vi.hoisted(() => {
  const data = new Map<string, unknown>();
  return {
    invokeMock: vi.fn(),
    storeData: data,
    storeMock: {
      get: vi.fn(async (key: string) => data.get(key)),
      set: vi.fn(async (key: string, value: unknown) => {
        data.set(key, value);
      }),
      save: vi.fn(async () => {}),
    },
  };
});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

vi.mock("@tauri-apps/plugin-store", () => ({
  LazyStore: class {
    get = storeMock.get;
    set = storeMock.set;
    save = storeMock.save;
  },
}));

import {
  loadPreferences,
  loadSettings,
  saveLanguageSetting,
  saveSettings,
  saveThemeSetting,
} from "@/config/settingsStore";
import {
  createSshDir,
  deleteSshEntry,
  disconnectSsh,
  getSshWslDistros,
  initialize,
  renameSshEntry,
  sshStorage,
} from "@/hooks/providers/ssh/sshSync";
import {
  getParentSshPath,
  getSshRootPath,
  isWslUncPath,
  isWslUncRoot,
  joinSshPath,
  normalizeSshPath,
} from "@/pages/Home/components/Ssh/sshPaths";
import { logger } from "@/utils/logger";
import type { EncryptedVault } from "@/utils/vault";

const sampleVault: EncryptedVault = {
  version: "2.0.0",
  cipher: "AES-256-GCM",
  vault: {
    iv: "iv-value",
    tag: "tag-value",
    ciphertext: "super-secret-ciphertext-payload",
  },
  key_slots: [],
};

describe("SSH client and settings persistence flow", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    storeData.clear();
    useCloudStore.setState({ activeProvider: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useCloudStore.setState({ activeProvider: null });
  });

  it("preserves leading and trailing spaces in password and passphrase on initialize", async () => {
    invokeMock.mockResolvedValueOnce(undefined);

    await initialize(
      {
        host: "example.com",
        port: "22",
        username: "alice",
        path: "/home/alice/.nexus",
        password: "  spaced-password  ",
        keyPassphrase: "  spaced-passphrase  ",
        privateKeyPath: "  C:\\Users\\alice\\.ssh\\id_ed25519  ",
      },
      "abc123",
    );

    expect(invokeMock).toHaveBeenCalledWith("connect_ssh", {
      host: "example.com",
      port: "22",
      username: "alice",
      caminho: "/home/alice/.nexus",
      password: "  spaced-password  ",
      keyPassphrase: "  spaced-passphrase  ",
      privateKeyPath: "C:\\Users\\alice\\.ssh\\id_ed25519",
      trustedFingerprint: "abc123",
    });
  });

  it("does not log vault ciphertext during download and disconnects cleanly", async () => {
    const infoSpy = vi.spyOn(logger, "info").mockImplementation(() => {});
    const serialized = JSON.stringify(sampleVault);

    invokeMock
      .mockResolvedValueOnce(true) // ssh_file_exists("nexus-vault.json")
      .mockResolvedValueOnce(serialized) // ssh_read_file
      .mockResolvedValueOnce(undefined); // disconnect_ssh

    const downloaded = await sshStorage.download();
    expect(downloaded).toEqual(sampleVault);
    expect(invokeMock).toHaveBeenNthCalledWith(1, "ssh_file_exists", {
      filename: "nexus-vault.json",
    });
    expect(invokeMock).toHaveBeenNthCalledWith(2, "ssh_read_file", {
      filename: "nexus-vault.json",
    });

    const loggedText = infoSpy.mock.calls.flat().join(" ");
    expect(loggedText).not.toContain(sampleVault.vault.ciphertext);

    await disconnectSsh();
    expect(invokeMock).toHaveBeenLastCalledWith("disconnect_ssh");
  });

  it("auto-reconnects once using saved SSH settings when session drops during use", async () => {
    useCloudStore.setState({ activeProvider: "ssh" });
    await saveSettings("ssh", null, {
      host: "example.com",
      port: "22",
      username: "alice",
      path: "/home/alice/.nexus",
    });
    invokeMock.mockClear();

    invokeMock
      .mockRejectedValueOnce(new Error("Nenhuma sessão SSH ativa.")) // 1st ssh_write_file fails
      .mockResolvedValueOnce(undefined) // connect_ssh reconnects
      .mockResolvedValueOnce(undefined); // retry ssh_write_file

    await expect(sshStorage.upload(sampleVault)).resolves.toBeUndefined();
    expect(invokeMock.mock.calls.map((c) => c[0])).toEqual([
      "ssh_write_file",
      "connect_ssh",
      "ssh_write_file",
    ]);
    expect(invokeMock).toHaveBeenLastCalledWith("ssh_write_file", {
      filename: "nexus-vault.json",
      content: JSON.stringify(sampleVault),
    });
  });

  it("does not retry destructive or security-blocked SSH errors", async () => {
    useCloudStore.setState({ activeProvider: "ssh" });
    await saveSettings("ssh", null, {
      host: "example.com",
      port: "22",
      username: "alice",
      path: "/home/alice/.nexus",
    });
    invokeMock.mockClear();

    invokeMock.mockRejectedValueOnce(
      new Error(
        "Não foi possível confirmar a gravação do cofre. Verifique a versão remota antes de tentar novamente.",
      ),
    );

    await expect(sshStorage.upload(sampleVault)).rejects.toThrow(
      "Não foi possível confirmar a gravação do cofre",
    );
    expect(invokeMock.mock.calls.map((c) => c[0])).toEqual(["ssh_write_file"]);
  });

  it("normalizes port in identityChanged, strips secrets from settings.json, and disconnects when switching provider", async () => {
    invokeMock.mockResolvedValue(undefined);

    await saveSettings("ssh", null, {
      host: "Example.COM",
      port: "022",
      username: "alice",
      path: "/home/alice/.nexus",
      password: "secret-password",
      keyPassphrase: "secret-passphrase",
    });

    const persisted = await loadSettings();
    expect(persisted?.config).toEqual({
      host: "Example.COM",
      port: "022",
      username: "alice",
      path: "/home/alice/.nexus",
    });

    // Updating port "022" -> "22" and case on same host/user must NOT delete keyring secrets
    await saveSettings("ssh", null, {
      host: "example.com",
      port: "22",
      username: "alice",
      path: "/home/alice/other",
    });
    expect(invokeMock).not.toHaveBeenCalledWith("delete_ssh_secret", expect.anything());

    // Switching from SSH to local disconnects SSH and wipes stored secrets
    await saveSettings("local", "C:\\Vaults", null);
    expect(invokeMock).toHaveBeenCalledWith("disconnect_ssh");
    expect(invokeMock).toHaveBeenCalledWith("delete_ssh_secret", {
      host: "example.com",
      port: "22",
      username: "alice",
      kind: "password",
    });
    expect(invokeMock).toHaveBeenCalledWith("delete_ssh_secret", {
      host: "example.com",
      port: "22",
      username: "alice",
      kind: "key-passphrase",
    });
  });

  it("preserves WSL2 UNC double-slash paths across normalization, joining, and parent navigation", async () => {
    expect(normalizeSshPath("\\\\wsl.localhost\\Ubuntu\\home\\elias\\")).toBe(
      "//wsl.localhost/Ubuntu/home/elias",
    );
    expect(normalizeSshPath("///WSL.LOCALHOST/Ubuntu//home/")).toBe(
      "//wsl.localhost/Ubuntu/home",
    );
    expect(normalizeSshPath("/wsl.localhost/Ubuntu")).toBe(
      "//wsl.localhost/Ubuntu",
    );
    expect(normalizeSshPath("\\\\wsl.localhost\\")).toBe("//wsl.localhost");
    expect(normalizeSshPath("\\\\wsl$\\Debian\\home")).toBe(
      "//wsl$/Debian/home",
    );
    expect(normalizeSshPath("C:\\Users\\elias")).toBe("/C:/Users/elias");

    expect(isWslUncPath("//wsl.localhost/Ubuntu")).toBe(true);
    expect(isWslUncRoot("//wsl.localhost")).toBe(true);
    expect(isWslUncRoot("//wsl.localhost/Ubuntu")).toBe(false);
    expect(getSshRootPath("//wsl.localhost/Ubuntu/home")).toBe(
      "//wsl.localhost",
    );
    expect(getSshRootPath("/C:/Users/elias")).toBe("/");

    expect(joinSshPath("//wsl.localhost", "Ubuntu")).toBe(
      "//wsl.localhost/Ubuntu",
    );
    expect(joinSshPath("//wsl.localhost/Ubuntu", "home")).toBe(
      "//wsl.localhost/Ubuntu/home",
    );
    expect(getParentSshPath("//wsl.localhost/Ubuntu/home")).toBe(
      "//wsl.localhost/Ubuntu",
    );
    expect(getParentSshPath("//wsl.localhost/Ubuntu")).toBe("//wsl.localhost");
    expect(getParentSshPath("//wsl.localhost")).toBe("//wsl.localhost");

    invokeMock.mockResolvedValueOnce([
      { name: "Ubuntu", homePath: "//wsl.localhost/Ubuntu/home/elias" },
      { name: "docker-desktop", homePath: null },
    ]);
    await expect(getSshWslDistros()).resolves.toEqual([
      { name: "Ubuntu", homePath: "//wsl.localhost/Ubuntu/home/elias" },
      { name: "docker-desktop", homePath: null },
    ]);
    expect(invokeMock).toHaveBeenCalledWith("ssh_wsl_distros");
  });

  it("invokes create, rename, and delete folder/entry commands cleanly", async () => {
    invokeMock
      .mockResolvedValueOnce("//wsl.localhost/Ubuntu/home/elias/.nexus")
      .mockResolvedValueOnce("cofre-novo")
      .mockResolvedValueOnce(undefined);

    await expect(
      createSshDir("//wsl.localhost/Ubuntu/home/elias", ".nexus"),
    ).resolves.toBe("//wsl.localhost/Ubuntu/home/elias/.nexus");
    expect(invokeMock).toHaveBeenCalledWith("ssh_create_dir", {
      parentPath: "//wsl.localhost/Ubuntu/home/elias",
      name: ".nexus",
    });

    await expect(
      renameSshEntry("//wsl.localhost/Ubuntu/home/elias", ".nexus", "cofre-novo"),
    ).resolves.toBe("cofre-novo");
    expect(invokeMock).toHaveBeenCalledWith("ssh_rename_entry", {
      parentPath: "//wsl.localhost/Ubuntu/home/elias",
      oldName: ".nexus",
      newName: "cofre-novo",
    });

    await expect(
      deleteSshEntry("//wsl.localhost/Ubuntu/home/elias", "cofre-novo", true),
    ).resolves.toBeUndefined();
    expect(invokeMock).toHaveBeenCalledWith("ssh_delete_entry", {
      parentPath: "//wsl.localhost/Ubuntu/home/elias",
      name: "cofre-novo",
      isDir: true,
    });
  });

  it("persists theme and language preferences in settings.json independently of provider", async () => {
    await saveThemeSetting("light");
    await saveLanguageSetting("en-US");

    await expect(loadPreferences()).resolves.toEqual({
      theme: "light",
      language: "en-US",
    });
    await expect(loadSettings()).resolves.toBeNull();

    await saveSettings("local", "C:\\Vaults", null);
    await expect(loadSettings()).resolves.toEqual({
      provider: "local",
      vaultPath: "C:\\Vaults",
      config: undefined,
      theme: "light",
      language: "en-US",
    });
  });
});
