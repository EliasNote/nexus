import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DownloadEvent, Update } from "@tauri-apps/plugin-updater";
import i18n from "@/i18n";

const tauriMocks = vi.hoisted(() => {
  if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }

  return {
    isTauri: vi.fn(() => true),
    getVersion: vi.fn(async () => "0.2.0"),
    check: vi.fn<() => Promise<Update | null>>(async () => null),
    relaunch: vi.fn(async () => {}),
    shellOpen: vi.fn(async () => {}),
    saveNow: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    appWindow: {
      isMaximized: vi.fn(async () => false),
      isFocused: vi.fn(async () => true),
      onResized: vi.fn(async () => () => {}),
      onFocusChanged: vi.fn(async () => () => {}),
      onCloseRequested: vi.fn(async () => () => {}),
      minimize: vi.fn(async () => {}),
      toggleMaximize: vi.fn(async () => {}),
      destroy: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    },
  };
});

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: tauriMocks.isTauri,
  invoke: vi.fn(async () => null),
}));

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: tauriMocks.getVersion,
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => tauriMocks.appWindow,
}));

vi.mock("@tauri-apps/plugin-updater", () => ({
  check: tauriMocks.check,
}));

vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: tauriMocks.relaunch,
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: tauriMocks.shellOpen,
}));

vi.mock("@/hooks/useSave", () => ({
  useSaveNow: () => tauriMocks.saveNow,
}));

vi.mock("@/hooks/useStorageSync", () => ({
  useStorageSync: () => ({
    disconnect: tauriMocks.disconnect,
    upload: vi.fn(),
    remove: vi.fn(),
  }),
}));

import { useUpdaterStore } from "@/hooks/useAppUpdater";
import { UpdateModal } from "@/desktop/UpdateModal";
import { TitleBar } from "@/desktop/TitleBar";
import { Config } from "@/pages/Dashboard/components/Config/Config";
// @ts-expect-error Script ESM de build sem declaração .d.ts dedicada
import { buildLatestManifest } from "../../scripts/generate-latest-json.mjs";

function createFakeUpdate(overrides?: Partial<Update>): Update {
  return {
    available: true,
    currentVersion: "0.2.0",
    version: "0.3.0",
    date: "2026-12-31T00:00:00Z",
    body: "- Suporte a atualização automática\n- Correções de segurança",
    rawJson: {},
    download: vi.fn(async (onEvent?: (event: DownloadEvent) => void) => {
      onEvent?.({ event: "Started", data: { contentLength: 1000 } });
      onEvent?.({ event: "Progress", data: { chunkLength: 500 } });
      onEvent?.({ event: "Progress", data: { chunkLength: 500 } });
      onEvent?.({ event: "Finished" });
    }),
    install: vi.fn(async () => {}),
    downloadAndInstall: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    rid: 1,
    ...overrides,
  } as unknown as Update;
}

describe("Auto-updater & latest.json manifest", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    tauriMocks.isTauri.mockReturnValue(true);
    tauriMocks.getVersion.mockResolvedValue("0.2.0");
    tauriMocks.check.mockResolvedValue(null);
    useUpdaterStore.getState().resetUpdaterState();
    await i18n.changeLanguage("pt-BR");
  });

  afterEach(async () => {
    useUpdaterStore.getState().resetUpdaterState();
    await i18n.changeLanguage("pt-BR");
  });

  it("builds latest.json manifest for Windows (NSIS/MSI) and Linux (DEB/RPM)", () => {
    const manifest = buildLatestManifest({
      version: "v0.3.0",
      releaseInfo: {
        body: "Release notes v0.3.0",
        publishedAt: "2026-12-31T12:00:00Z",
        assets: [
          {
            name: "nexus_0.3.0_x64-setup.exe",
            url: "https://github.com/EliasNote/nexus/releases/download/v0.3.0/nexus_0.3.0_x64-setup.exe",
          },
          {
            name: "nexus_0.3.0_x64_en-US.msi",
            url: "https://github.com/EliasNote/nexus/releases/download/v0.3.0/nexus_0.3.0_x64_en-US.msi",
          },
          {
            name: "nexus_0.3.0_amd64.deb",
            url: "https://github.com/EliasNote/nexus/releases/download/v0.3.0/nexus_0.3.0_amd64.deb",
          },
          {
            name: "nexus-0.3.0-1.x86_64.rpm",
            url: "https://github.com/EliasNote/nexus/releases/download/v0.3.0/nexus-0.3.0-1.x86_64.rpm",
          },
        ],
      },
      signatures: {
        "nexus_0.3.0_x64-setup.exe": "SIG_NSIS",
        "nexus_0.3.0_x64_en-US.msi": "SIG_MSI",
        "nexus_0.3.0_amd64.deb": "SIG_DEB",
        "nexus-0.3.0-1.x86_64.rpm": "SIG_RPM",
      },
    });

    expect(manifest.version).toBe("0.3.0");
    expect(manifest.notes).toBe("Release notes v0.3.0");
    expect(manifest.pub_date).toBe("2026-12-31T12:00:00Z");
    expect(manifest.platforms["windows-x86_64-nsis"].signature).toBe("SIG_NSIS");
    expect(manifest.platforms["windows-x86_64"].signature).toBe("SIG_NSIS");
    expect(manifest.platforms["windows-x86_64-msi"].signature).toBe("SIG_MSI");
    expect(manifest.platforms["linux-x86_64-deb"].signature).toBe("SIG_DEB");
    expect(manifest.platforms["linux-x86_64-rpm"].signature).toBe("SIG_RPM");
  });

  it("normalizes temporary untagged draft URLs in latest.json to the final tag URL", () => {
    const manifest = buildLatestManifest({
      version: "0.3.0",
      tagName: "v0.3.0",
      releaseInfo: {
        body: "Draft release",
        publishedAt: "",
        assets: [
          {
            name: "nexus_0.3.0_x64-setup.exe",
            url: "https://github.com/EliasNote/nexus/releases/download/untagged-9f8e7d6c5b/nexus_0.3.0_x64-setup.exe",
          },
        ],
      },
      signatures: {
        "nexus_0.3.0_x64-setup.exe": "SIG_NSIS",
      },
    });

    expect(manifest.platforms["windows-x86_64-nsis"].url).toBe(
      "https://github.com/EliasNote/nexus/releases/download/v0.3.0/nexus_0.3.0_x64-setup.exe",
    );
  });

  it("shows non-invasive corner toast on startup without blocking modal and installs on confirm", async () => {
    const user = userEvent.setup();
    const fakeUpdate = createFakeUpdate();
    tauriMocks.check.mockResolvedValueOnce(fakeUpdate);

    render(<UpdateModal />);

    expect(await screen.findByRole("status")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("A versão v0.3.0 está pronta para instalar.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Atualizar agora" }));

    await waitFor(() => {
      expect(fakeUpdate.download).toHaveBeenCalledTimes(1);
      expect(tauriMocks.disconnect).toHaveBeenCalledTimes(1);
      expect(fakeUpdate.install).toHaveBeenCalledTimes(1);
      expect(tauriMocks.relaunch).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps subtle TitleBar pill after dismissing toast and opens details modal on click", async () => {
    const user = userEvent.setup();
    const fakeUpdate = createFakeUpdate();
    tauriMocks.check.mockResolvedValueOnce(fakeUpdate);

    render(
      <>
        <TitleBar />
        <UpdateModal />
      </>,
    );

    expect(await screen.findByRole("status")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dispensar" }));

    await waitFor(() => {
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    const pillButton = screen.getByRole("button", {
      name: /Atualização v0\.3\.0 disponível/,
    });
    expect(pillButton).toBeInTheDocument();

    await user.click(pillButton);

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/Suporte a atualização automática/)).toBeInTheDocument();
  });

  it("ignores network errors silently during startup check", async () => {
    tauriMocks.check.mockRejectedValueOnce(new Error("Network offline"));

    render(<UpdateModal />);

    await waitFor(() => {
      expect(tauriMocks.check).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useUpdaterStore.getState().status).toBe("idle");
  });

  it("allows manual update check in Settings and reports up-to-date status", async () => {
    const user = userEvent.setup();
    tauriMocks.check.mockResolvedValueOnce(null);

    render(<Config />);

    expect(await screen.findByText("Versão instalada: v0.2.0")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "VERIFICAR ATUALIZAÇÕES" }));

    expect(
      await screen.findByText("Você já está na versão mais recente."),
    ).toBeInTheDocument();
  });

  it("treats missing remote latest.json (release still building) as up-to-date instead of error", async () => {
    const user = userEvent.setup();
    tauriMocks.check.mockRejectedValueOnce(
      new Error("Could not fetch a valid release JSON from the remote"),
    );

    render(<Config />);

    await user.click(screen.getByRole("button", { name: "VERIFICAR ATUALIZAÇÕES" }));

    expect(
      await screen.findByText("Você já está na versão mais recente."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Não foi possível verificar atualizações agora."),
    ).not.toBeInTheDocument();
  });

  it("still shows connection error on manual check when network actually fails", async () => {
    const user = userEvent.setup();
    tauriMocks.check.mockRejectedValueOnce(
      new Error("error sending request for url (https://github.com/...)"),
    );

    render(<Config />);

    await user.click(screen.getByRole("button", { name: "VERIFICAR ATUALIZAÇÕES" }));

    expect(
      await screen.findByText("Não foi possível verificar atualizações agora."),
    ).toBeInTheDocument();
  });
});
