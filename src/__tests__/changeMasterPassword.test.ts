import { describe, expect, it } from "vitest";
import { cryptoService } from "@/utils/worker";

describe("cryptoService.changeMasterPassword", () => {
  it("updates the master password key slot while preserving the existing recovery phrase", async () => {
    const { vault, encryptedVault, recoveryPhrase } =
      await cryptoService.setupInitialVault("old-master-pass", "pt-BR");

    // Mistyping current password throws and keeps the active session DEK usable
    await expect(
      cryptoService.changeMasterPassword(
        encryptedVault,
        "wrong-current-pass",
        "new-master-pass",
        vault,
      ),
    ).rejects.toThrow(/Senha incorreta/);

    await expect(cryptoService.getInitialData(vault)).resolves.toEqual({
      autoSaveInterval: vault.autoSaveInterval,
      directories: [],
      credentials: [],
    });

    // Valid current password produces a new EncryptedVault
    const updatedEnvelope = await cryptoService.changeMasterPassword(
      encryptedVault,
      "old-master-pass",
      "new-master-pass",
      vault,
    );

    // Old password no longer unlocks
    await expect(
      cryptoService.decryptVault(updatedEnvelope, false, "old-master-pass"),
    ).rejects.toThrow(/Senha incorreta/);

    // New password unlocks
    await expect(
      cryptoService.decryptVault(updatedEnvelope, false, "new-master-pass"),
    ).resolves.toEqual(vault);

    // Original recovery phrase STILL unlocks
    await expect(
      cryptoService.decryptVault(updatedEnvelope, true, recoveryPhrase),
    ).resolves.toEqual(vault);
  }, 30000);
});
