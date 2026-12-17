import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCloudStore } from "@/hooks/useCloudStore";
import { googleDriveStorage } from "@/hooks/providers/google/useGoogleDrive";

describe("googleDriveStorage.exists", () => {
  beforeEach(() => {
    useCloudStore.setState({ accessToken: "google-token" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useCloudStore.setState({ accessToken: null });
  });

  it("returns false when the vault file is not found", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ files: [] }),
      }),
    );

    await expect(googleDriveStorage.exists()).resolves.toBe(false);
  });

  it("returns true when the vault file is found", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ files: [{ id: "vault-id" }] }),
      }),
    );

    await expect(googleDriveStorage.exists()).resolves.toBe(true);
  });
});
