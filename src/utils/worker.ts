import {
  type Credential,
  type EncryptedData,
  type Vault,
  type EncryptedVault,
  type CredentialSummary,
  type LoginCredential,
  type VaultSummarizedData,
  type Directory,
  VERSION,
  type KeyAccessMethod,
  CIPHER,
  KEY_ACCESS_METHODS,
  type KdfConfig,
  KDF_NAME,
} from "@/utils/vault";
import { expose } from "comlink";
import { argon2id } from "hash-wasm";
import { sha1 } from "js-sha1";
import { ZxcvbnFactory } from "@zxcvbn-ts/core";
import { getInitialVault } from "./initialVault";
import { logger } from "./logger";
import * as bip39 from '@scure/bip39';
import { wordlist as wordlist_pt } from '@scure/bip39/wordlists/portuguese.js';
import { wordlist as wordlist_en } from '@scure/bip39/wordlists/english.js';

let DEK: CryptoKey | null = null;

const KDFparams = {
  memory: 65536,
  iterations: 3,
  parallelism: 1,
  hashLength: 32,
  outputType: "binary" as const,
};

const zxcvbn = new ZxcvbnFactory({
  dictionary: {},
  graphs: {},
});

type CryptoBytes = Uint8Array<ArrayBuffer>;

const getErrorDetails = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);

  const cause = error.cause;
  const causeDetails =
    cause === undefined
      ? ""
      : `; causa: ${
          cause instanceof Error
            ? `${cause.name}: ${cause.message}`
            : String(cause)
        }`;

  return `${error.name}: ${error.message}${causeDetails}`;
};

const createBytes = (length: number): CryptoBytes =>
  new Uint8Array(length) as CryptoBytes;

const bytesFromBuffer = (buffer: ArrayBuffer): CryptoBytes =>
  new Uint8Array(buffer) as CryptoBytes;

const base64ToUint8Array = (base64: string): CryptoBytes => {
  const binaryString = atob(base64);
  const bytes = createBytes(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
};

export const uint8ArrayToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

const verifyCompromised = async (hash: string): Promise<boolean | null> => {
  try {
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);

    const res = await fetch(
      `https://api.pwnedpasswords.com/range/${prefix}`,
      {
        signal: controller.signal,
        headers: {
          "Add-Padding": "true",
        },
      }
    );
    clearTimeout(timeoutId);

    if (!res.ok) return null;

    const compromisedPasswords = await res.text();
    return compromisedPasswords.split("\n").some((line) => {
      const [hashSuffix, count] = line.trim().split(":");
      return hashSuffix === suffix && Number(count) > 0;
    });
  } catch (err) {
    logger.warn("Não foi possível checar vazamento online (offline ou timeout):", err);
    return null;
  }
};

const verifyWeak = (password: string): boolean => {
  const result = zxcvbn.check(password);
  return result.score < 3;
};

const verifyReused = (
  id: string,
  password: string,
  credentials: Credential[],
): string[] => {
  const reusedIds = credentials
    .filter(
      (credential) =>
        (credential as LoginCredential).password === password &&
        credential.id !== id &&
        !credential.isDeleted,
    )
    .map((credential) => credential.id);

  if (reusedIds.length === 0) {
    return [];
  }

  return Array.from(new Set([id, ...reusedIds])).sort();
};

const verifyReneval = (lastPasswordChange: Date): boolean => {
  const days = 90;
  const timeSinceLastChange =
    new Date().getTime() - lastPasswordChange.getTime();
  return timeSinceLastChange > days * 24 * 60 * 60 * 1000;
}

const encrypt = async (pass: CryptoKey | null, plaintext: string): Promise<EncryptedData> => {
  if (!pass) throw new Error("Chave não importada no Worker");
  const iv = crypto.getRandomValues(createBytes(12));
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv.buffer as ArrayBuffer },
    pass,
    new TextEncoder().encode(plaintext).buffer as ArrayBuffer,
  );
  const encryptedBytes = bytesFromBuffer(encryptedBuffer);
  return {
    ciphertext: uint8ArrayToBase64(encryptedBytes.slice(0, -16)),
    tag: uint8ArrayToBase64(encryptedBytes.slice(-16)),
    iv: uint8ArrayToBase64(iv),
  };
};


const encryptData = async (plaintext: string, dek?: CryptoKey | undefined): Promise<EncryptedData> => {
  return encrypt(dek || DEK, plaintext);
};

const decrypt = async (pass: CryptoKey | null, data: EncryptedData): Promise<string> => {
  if (!pass) throw new Error("Chave vazia");
  const ciphertext = base64ToUint8Array(data.ciphertext);
  const iv = base64ToUint8Array(data.iv);
  const tag = base64ToUint8Array(data.tag);
  const combined = createBytes(ciphertext.length + tag.length);
  combined.set(ciphertext);
  combined.set(tag, ciphertext.length);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv.buffer as ArrayBuffer, tagLength: 128 },
    pass,
    combined.buffer as ArrayBuffer,
  );
  return new TextDecoder().decode(decryptedBuffer);
};

const unwrapRawDek = async (
  kek: CryptoKey,
  encryptedDek: EncryptedData,
): Promise<CryptoBytes> => {
  const iv = base64ToUint8Array(encryptedDek.iv);
  const ciphertext = base64ToUint8Array(encryptedDek.ciphertext);
  const tag = base64ToUint8Array(encryptedDek.tag);

  const combined = createBytes(ciphertext.length + tag.length);
  combined.set(ciphertext);
  combined.set(tag, ciphertext.length);

  const rawDek = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, tagLength: 128 },
    kek,
    combined,
  );

  return bytesFromBuffer(rawDek);
};

const unwrapDek = async (
  kek: CryptoKey,
  encryptedDek: EncryptedData,
): Promise<CryptoKey> => {
  const rawDek = await unwrapRawDek(kek, encryptedDek);
  try {
    return await crypto.subtle.importKey(
      "raw",
      rawDek.buffer as ArrayBuffer,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    rawDek.fill(0);
  }
};

const decryptData = async (data: EncryptedData, dek?: CryptoKey | undefined): Promise<string> => {
  return decrypt(dek || DEK, data);
};

const derive = async(password: string, saltBytes: Uint8Array, kdf: KdfConfig): Promise<CryptoKey> => {
  const kekBytes = await argon2id({
    password,
    salt: saltBytes,
    iterations: kdf.parameters.iterations,
    memorySize: kdf.parameters.memory,
    parallelism: kdf.parameters.parallelism,
    hashLength: kdf.parameters.hashLength,
    outputType: kdf.parameters.outputType,
  });

  const KEK = await crypto.subtle.importKey(
    "raw",
    kekBytes.buffer as ArrayBuffer,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
  kekBytes.fill(0);
  return KEK;
}

const encryptDek = async (
  kek: CryptoKey,
  dek: CryptoBytes,
): Promise<{ cryptoDek: ArrayBuffer; iv: CryptoBytes }> => {
  const iv = crypto.getRandomValues(createBytes(12));

  const cryptoDek = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    kek,
    dek,
  );

  return { cryptoDek, iv };
};

const getSingleCredential = async (encryptedCredential: EncryptedData): Promise<string> => {
  return await decryptData(encryptedCredential);
};

const reencryptVaultData = async (vault: Vault, decryptingDek: CryptoKey): Promise<Vault> => {
  if (!DEK) throw new Error("DEK não importada no Worker");

  const directories = await encryptData(await decrypt(decryptingDek, vault.directories));
  const credentials = Object.fromEntries(
    await Promise.all(
      Object.entries(vault.credentials).map(async ([id, encryptedCredential]) => [
        id,
        await encryptData(await decrypt(decryptingDek, encryptedCredential)),
      ] as const),
    ),
  );

  return {
    ...vault,
    directories,
    credentials,
  };
};

const getDek = async (envelope: EncryptedVault, isRecoveryKey: boolean, password: string): Promise<CryptoKey> => {
  if (envelope.cipher !== CIPHER) {
    throw new Error(`Unsupported cipher: ${envelope.cipher}`);
  }

  const keyAccess = envelope.key_slots.find((slot) =>
    slot.type === (isRecoveryKey
      ? KEY_ACCESS_METHODS.RECOVERY_KEY
      : KEY_ACCESS_METHODS.MASTER_PASSWORD),
  );
  if (!keyAccess) {
    throw new Error("Key access method not found in vault");
  }
  if (keyAccess.kdf.name !== KDF_NAME) {
    throw new Error(`Unsupported KDF: ${keyAccess.kdf.name}`);
  }

  const saltBytes = base64ToUint8Array(keyAccess.kdf.salt);
  const kek = await derive(password, saltBytes, keyAccess.kdf);
  return await unwrapDek(kek, keyAccess.encrypted_dek);
}

const cryptoService = {
  async verifyCompromised(password: string): Promise<boolean | null> {
    return await verifyCompromised(sha1(password).toUpperCase());
  },

  verifyWeak(password: string): boolean {
    return verifyWeak(password);
  },

  async decryptVault(
    envelope: EncryptedVault,
    isRecoveryKey: boolean,
    password?: string,
    dek?: CryptoKey
  ): Promise<Vault> {
    DEK = null;
    if (!dek && !password) throw new Error("Password is required for decryption");

    try {
      DEK = dek ?? await getDek(envelope, isRecoveryKey, password!);

      return JSON.parse(await decryptData(envelope.vault)) as Vault;
    } catch (e) {
      DEK = null;
      throw new Error(
        `Senha incorreta ou cofre corrompido. Detalhe: ${getErrorDetails(e)}`,
        { cause: e },
      );
    }
  },

  async encryptVault(
    vault: Vault,
    key_slots: KeyAccessMethod[]
  ): Promise<EncryptedVault> {
    if (!DEK) throw new Error("DEK não importada no Worker");

    return {
      version: VERSION,
      cipher: CIPHER,
      vault: await encryptData(JSON.stringify(vault)),
      key_slots,
    };
  },

  async changeMasterPassword(
    envelope: EncryptedVault,
    currentPassword: string,
    newPassword: string,
    currentVault?: Vault,
  ): Promise<EncryptedVault> {
    if (envelope.cipher !== CIPHER) {
      throw new Error(`Unsupported cipher: ${envelope.cipher}`);
    }

    const currentMasterSlot = envelope.key_slots.find(
      (slot) => slot.type === KEY_ACCESS_METHODS.MASTER_PASSWORD,
    );
    if (!currentMasterSlot) {
      throw new Error("Key access method not found in vault");
    }
    if (currentMasterSlot.kdf.name !== KDF_NAME) {
      throw new Error(`Unsupported KDF: ${currentMasterSlot.kdf.name}`);
    }

    let rawDek: CryptoBytes;
    try {
      const currentSaltBytes = base64ToUint8Array(currentMasterSlot.kdf.salt);
      const currentKek = await derive(
        currentPassword,
        currentSaltBytes,
        currentMasterSlot.kdf,
      );
      rawDek = await unwrapRawDek(currentKek, currentMasterSlot.encrypted_dek);
    } catch (e) {
      throw new Error(
        `Senha incorreta ou cofre corrompido. Detalhe: ${getErrorDetails(e)}`,
        { cause: e },
      );
    }

    const newSaltBytes = crypto.getRandomValues(createBytes(16));
    try {
      const newKdfConfig: KdfConfig = {
        name: KDF_NAME,
        salt: uint8ArrayToBase64(newSaltBytes),
        parameters: KDFparams,
      };

      const newKek = await derive(newPassword, newSaltBytes, newKdfConfig);
      const { cryptoDek, iv } = await encryptDek(newKek, rawDek);
      const encryptedDekBytes = bytesFromBuffer(cryptoDek);

      const newMasterSlot: KeyAccessMethod = {
        type: KEY_ACCESS_METHODS.MASTER_PASSWORD,
        kdf: newKdfConfig,
        encrypted_dek: {
          iv: uint8ArrayToBase64(iv),
          tag: uint8ArrayToBase64(encryptedDekBytes.slice(-16)),
          ciphertext: uint8ArrayToBase64(encryptedDekBytes.slice(0, -16)),
        },
      };
      iv.fill(0);

      const dekKey = await crypto.subtle.importKey(
        "raw",
        rawDek.buffer as ArrayBuffer,
        { name: "AES-GCM" },
        false,
        ["encrypt", "decrypt"],
      );

      const vaultJson = currentVault
        ? JSON.stringify(currentVault)
        : await decrypt(dekKey, envelope.vault);

      DEK = dekKey;
      const updatedEncryptedVault = await encrypt(dekKey, vaultJson);

      const otherKeySlots = envelope.key_slots.filter(
        (slot) => slot.type !== KEY_ACCESS_METHODS.MASTER_PASSWORD,
      );

      return {
        version: VERSION,
        cipher: CIPHER,
        vault: updatedEncryptedVault,
        key_slots: [newMasterSlot, ...otherKeySlots],
      };
    } finally {
      rawDek.fill(0);
      newSaltBytes.fill(0);
    }
  },

  async setupInitialVault(
    password: string,
    language: string,
    baseVault?: Vault,
  ): Promise<{ vault: Vault; encryptedVault: EncryptedVault; recoveryPhrase: string }> {
    const oldDek = baseVault ? DEK : null;
    if (baseVault && !oldDek) {
      throw new Error("Old DEK is not loaded in the Worker");
    }
    if (!baseVault) DEK = null;

    const saltBase64Pass = base64ToUint8Array(uint8ArrayToBase64(crypto.getRandomValues(new Uint8Array(16))));
    const saltBase64Reco = base64ToUint8Array(uint8ArrayToBase64(crypto.getRandomValues(new Uint8Array(16))));

    const words = bip39.generateMnemonic((language).startsWith("en") ? wordlist_en : wordlist_pt);

    const kdfConfigPass: KdfConfig = {
      name: KDF_NAME,
      salt: uint8ArrayToBase64(saltBase64Pass),
      parameters: KDFparams,
    }

    const kdfConfigReco: KdfConfig = {
      name: KDF_NAME,
      salt: uint8ArrayToBase64(saltBase64Reco),
      parameters: KDFparams,
    }

    const KEKpass = await derive(password, saltBase64Pass, kdfConfigPass);
    const KEKreco = await derive(words, saltBase64Reco, kdfConfigReco);

    const rawDek = crypto.getRandomValues(createBytes(32));
    try {
      DEK = await crypto.subtle.importKey(
        "raw",
        rawDek.buffer as ArrayBuffer,
        { name: "AES-GCM" },
        false,
        ["encrypt", "decrypt"],
      );

      const { cryptoDek: encryptedDekPassBuffer, iv: ivPass } = await encryptDek(KEKpass, rawDek);
      const { cryptoDek: encryptedDekRecoBuffer, iv: ivReco } = await encryptDek(KEKreco, rawDek)

      const encryptedDekBytesPass = bytesFromBuffer(encryptedDekPassBuffer);
      const encryptedDekBytesReco = bytesFromBuffer(encryptedDekRecoBuffer);

      const encryptedDekPass: EncryptedData = {
        iv: uint8ArrayToBase64(ivPass),
        tag: uint8ArrayToBase64(encryptedDekBytesPass.slice(-16)),
        ciphertext: uint8ArrayToBase64(encryptedDekBytesPass.slice(0, -16)),
      };
      ivPass.fill(0);

      const encryptedDekReco: EncryptedData = {
        iv: uint8ArrayToBase64(ivReco),
        tag: uint8ArrayToBase64(encryptedDekBytesReco.slice(-16)),
        ciphertext: uint8ArrayToBase64(encryptedDekBytesReco.slice(0, -16)),
      };
      ivReco.fill(0);

      const vault = baseVault && oldDek
        ? await reencryptVaultData(baseVault, oldDek)
        : await getInitialVault(await encryptData("[]"), {});

      const encryptedVault = await encryptData(JSON.stringify(vault));

      const passMethod: KeyAccessMethod = {
        type: KEY_ACCESS_METHODS.MASTER_PASSWORD,
        kdf: {
          name: KDF_NAME,
          salt: uint8ArrayToBase64(saltBase64Pass),
          parameters: KDFparams,
        },
        encrypted_dek: encryptedDekPass,
      };

      const recoMethod: KeyAccessMethod = {
        type: KEY_ACCESS_METHODS.RECOVERY_KEY,
        kdf: {
          name: KDF_NAME,
          salt: uint8ArrayToBase64(saltBase64Reco),
          parameters: KDFparams,
        },
        encrypted_dek: encryptedDekReco,
      };

      const encryptedVaultEnvelope: EncryptedVault = {
        version: VERSION,
        cipher: CIPHER,
        vault: encryptedVault,
        key_slots: [passMethod, recoMethod],
      };

      return {
        vault,
        encryptedVault: encryptedVaultEnvelope,
        recoveryPhrase: words,
      };
    } catch (error) {
      DEK = null;
      throw error;
    } finally {
      rawDek.fill(0);
    }
  },

  async destroyKey() {
    DEK = null;
  },

  async verifyCredentials(
    vault: Vault,
    summarizedVault: VaultSummarizedData
  ): Promise<VaultSummarizedData> {
    const credentials: Credential[] = await Promise.all(
      Object.values(vault.credentials).map(async (encryptedCredential) =>
        JSON.parse(await decryptData(encryptedCredential)),
      ),
    );

    const updatedCredentials = summarizedVault.credentials.map((c) => {
      if (c.type !== "login") return c;

      const credential = credentials.find((x) => x.id === c.id) as LoginCredential | undefined;

      if (!credential || !credential.password || credential.isDeleted) {
        return {
          ...c,
          auditInfo: c.auditInfo ? { ...c.auditInfo, reusedsIds: [] } : null,
        };
      }

      const reusedsIds = verifyReused(c.id, credential.password, credentials);
      const isRenewal = credential.lastPasswordChange
        ? verifyReneval(new Date(credential.lastPasswordChange))
        : false;

      return {
        ...c,
        auditInfo: {
          isCompromised: c.auditInfo?.isCompromised ?? null,
          isWeak: c.auditInfo?.isWeak ?? false,
          reusedsIds,
          isRenewal,
        },
      };
    });

    return {
      ...summarizedVault,
      credentials: updatedCredentials,
    };
  },

  async getInitialData(
    vault: Vault,
  ): Promise<VaultSummarizedData> {
    const directories: Directory[] = JSON.parse(await decryptData(vault.directories));
    const directoriesData = directories.map((f) => ({
      id: f.id,
      name: f.name,
      icon: f.icon,
      colorHex: f.colorHex,
    }));

    const credentials: Credential[] = await Promise.all(
      Object.values(vault.credentials).map(async (encryptedCredential) =>
        JSON.parse(await decryptData(encryptedCredential)),
      ),
    );

    const passwordsHashes = new Map<string, string>();

    credentials.forEach((c) => {
      if (c.type === "login" && c.password && !c.isDeleted) {
        passwordsHashes.set(c.id, sha1(c.password).toUpperCase());
      }
    });

    const passwordsHashesSet = new Set<string>(passwordsHashes.values());

    const compromisedResults = new Map(
      await Promise.all(
        Array.from(passwordsHashesSet, async (hash) => [
          hash,
          await verifyCompromised(hash),
        ] as const)
      )
    );

    const credentialsData: CredentialSummary[] = credentials.map((c) => {
      let auditInfo = null;

      const password = c.password;

      if (password && c.type === "login") {
        auditInfo = {
          isCompromised: compromisedResults.get(passwordsHashes.get(c.id)!),
          isWeak: verifyWeak(password),
          reusedsIds: verifyReused(c.id, password, credentials),
          isRenewal: c.lastPasswordChange ? verifyReneval(new Date(c.lastPasswordChange)) : false,
        }
      }

      const credentialData: CredentialSummary = {
        id: c.id,
        type: c.type,
        title: c.title,
        username: c.type === "login" ? c.username : null,
        holderName: c.type === "card" ? c.holderName : null,
        name: c.type === "note" ? c.name : null,
        auditInfo: auditInfo,
        directoriesIds: c.directoriesIds,
        isFavorite: c.isFavorite,
        isDeleted: c.isDeleted,
      };
      
      return credentialData;
    });

    return { autoSaveInterval: vault.autoSaveInterval, directories: directoriesData, credentials: credentialsData };
  },

  async getPassword(
    encryptedVault: Vault,
    id: string,
  ): Promise<string | null> {
    const encryptedCredential = encryptedVault.credentials[id];
    if (!encryptedCredential) return null;

    const decryptedStr = await getSingleCredential(encryptedCredential);
    const credential = JSON.parse(decryptedStr);

    return credential.password || null;
  },

  async updateVaultFromSummary(
    vault: Vault,
    summary: VaultSummarizedData,
  ): Promise<Vault> {
    const newDirectories = await encryptData(
      JSON.stringify(summary.directories),
    );

    const newAutoSaveInterval = summary.autoSaveInterval;
    const newCredentials: { [uuid: string]: EncryptedData } = {};
    const summaryMap = new Map(summary.credentials.map((e) => [e.id, e]));

    for (const [id, encryptedCredential] of Object.entries(vault.credentials)) {
      const summaryCredential = summaryMap.get(id);

      if (!summaryCredential) {
        continue;
      }

      const decryptedStr = await getSingleCredential(encryptedCredential);
      const decryptedCredential = JSON.parse(decryptedStr);

      const mergedCredential = {
        ...decryptedCredential,
        title: summaryCredential.title,
        username:
          summaryCredential.type === "login"
            ? summaryCredential.username
            : decryptedCredential.username,
        holderName:
          summaryCredential.type === "card"
            ? summaryCredential.holderName
            : decryptedCredential.holderName,
        name:
          summaryCredential.type === "note"
            ? summaryCredential.name
            : decryptedCredential.name,
        directoriesIds: summaryCredential.directoriesIds,
        isFavorite: summaryCredential.isFavorite,
        isDeleted: summaryCredential.isDeleted,
      };

      newCredentials[id] = await encryptData(JSON.stringify(mergedCredential));
    }

    return {
      ...vault,
      autoSaveInterval: newAutoSaveInterval,
      directories: newDirectories,
      credentials: newCredentials,
    };
  },

  async getCredential(
    id: string,
    vault: Vault,
  ): Promise<Credential | null> {
    const encryptedCredential = vault.credentials[id];
    if (!encryptedCredential) return null;
    const decryptedStr = await getSingleCredential(encryptedCredential);
    return JSON.parse(decryptedStr);
  },

  async updateVaultFromCredential(
    vault: Vault,
    credential: Credential,
  ): Promise<Vault> {
    const updatedCredentials = await this.updateCredentials(vault, credential);
    return {
      ...vault,
      credentials: updatedCredentials,
    };
  },

  async updateVaultFromCredentialAndTrackPasswordChange(
    vault: Vault,
    credential: Credential,
  ): Promise<Vault> {
    const previousCredential = await this.getCredential(
      credential.id,
      vault,
    );
    const now = new Date().toISOString();
    const currentPassword = credential.password ?? "";
    const previousPassword = previousCredential?.password ?? "";
    const shouldTrackPasswordChange =
      currentPassword.length > 0 || previousPassword.length > 0;
    const passwordChanged =
      shouldTrackPasswordChange && currentPassword !== previousPassword;

    const updatedCredential: Credential = {
      ...credential,
      updatedAt: now,
      lastPasswordChange: passwordChanged ? now : credential.lastPasswordChange,
    };

    return this.updateVaultFromCredential(vault, updatedCredential);
  },

  async updateCredentials(
    vault: Vault,
    credential: Credential,
  ): Promise<{ [uuid: string]: EncryptedData }> {
    const updatedCredentials = { ...vault.credentials };

    if (credential) {
      updatedCredentials[credential.id] = await encryptData(
        JSON.stringify(credential),
      );
    }
    return updatedCredentials;
  },

};

export { cryptoService };
export type CryptoService = typeof cryptoService;
expose(cryptoService);
