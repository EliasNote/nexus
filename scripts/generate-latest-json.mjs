import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

function detectArch(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.includes("aarch64") || lower.includes("arm64")) {
    return "aarch64";
  }
  if (lower.includes("i686") || lower.includes("i386") || lower.includes("x86_32")) {
    return "i686";
  }
  return "x86_64";
}

function detectPlatformTargets(assetName) {
  const arch = detectArch(assetName);
  const lower = assetName.toLowerCase();

  if (lower.endsWith(".exe") || lower.endsWith(".nsis.zip") || lower.endsWith(".exe.zip")) {
    return {
      specific: `windows-${arch}-nsis`,
      fallback: `windows-${arch}`,
      isPreferredWindowsFallback: true,
    };
  }

  if (lower.endsWith(".msi") || lower.endsWith(".msi.zip")) {
    return {
      specific: `windows-${arch}-msi`,
      fallback: `windows-${arch}`,
      isPreferredWindowsFallback: false,
    };
  }

  if (lower.endsWith(".deb")) {
    return {
      specific: `linux-${arch}-deb`,
      fallback: null,
      isPreferredWindowsFallback: false,
    };
  }

  if (lower.endsWith(".rpm")) {
    return {
      specific: `linux-${arch}-rpm`,
      fallback: null,
      isPreferredWindowsFallback: false,
    };
  }

  if (lower.endsWith(".appimage") || lower.endsWith(".appimage.tar.gz")) {
    return {
      specific: `linux-${arch}-appimage`,
      fallback: `linux-${arch}`,
      isPreferredWindowsFallback: false,
    };
  }

  if (lower.endsWith(".app.tar.gz")) {
    return {
      specific: `darwin-${arch}-app`,
      fallback: `darwin-${arch}`,
      isPreferredWindowsFallback: false,
    };
  }

  return null;
}

/**
 * Constrói o manifesto estático `latest.json` compatível com Tauri v2 Updater.
 *
 * @param {object} params
 * @param {string} params.version Versão sem o prefixo `v` (ex: `0.2.0`)
 * @param {string} [params.tagName] Tag exata da release no GitHub (ex: `v0.2.0`)
 * @param {{ body?: string, publishedAt?: string, assets?: Array<{ name: string, url: string }> }} params.releaseInfo
 * @param {Record<string, string>} params.signatures Mapa `{ "<nomeDoInstalador>": "<conteudoDoSig>" }`
 */
export function buildLatestManifest({ version, tagName, releaseInfo, signatures }) {
  const cleanVersion = version.replace(/^v/, "").trim();
  if (!cleanVersion) {
    throw new Error("A versão do manifesto latest.json não pode ser vazia.");
  }
  const resolvedTag = (tagName ?? (version.trim().startsWith("v") ? version.trim() : `v${cleanVersion}`)).trim();

  const assets = releaseInfo?.assets ?? [];
  const assetUrlByName = new Map();
  for (const asset of assets) {
    if (asset?.name && asset?.url) {
      // Releases em modo --draft no GitHub podem expor temporariamente URLs "untagged-*";
      // normalizamos para a tag definitiva antes de publicar a release.
      const permanentUrl = asset.url.replace(
        /\/releases\/download\/untagged-[^/]+\//,
        `/releases/download/${encodeURIComponent(resolvedTag)}/`,
      );
      assetUrlByName.set(asset.name, permanentUrl);
    }
  }

  const platforms = {};
  const preferredFallbacks = new Set();

  for (const [installerName, rawSignature] of Object.entries(signatures)) {
    const signature = rawSignature.trim();
    if (!signature) continue;

    // O GitHub substitui espaços por pontos no nome de assets enviados em releases.
    const normalizedName = installerName.replace(/ /g, ".");
    const url = assetUrlByName.get(installerName) ?? assetUrlByName.get(normalizedName);
    if (!url) {
      throw new Error(
        `Asset "${installerName}" possui assinatura .sig, mas não foi encontrado nos assets publicados da GitHub Release.`,
      );
    }

    const targets = detectPlatformTargets(installerName);
    if (!targets) continue;

    platforms[targets.specific] = { signature, url };

    if (targets.fallback) {
      const canSetFallback =
        !platforms[targets.fallback] ||
        (targets.isPreferredWindowsFallback && !preferredFallbacks.has(targets.fallback));

      if (canSetFallback) {
        platforms[targets.fallback] = { signature, url };
        if (targets.isPreferredWindowsFallback) {
          preferredFallbacks.add(targets.fallback);
        }
      }
    }
  }

  if (Object.keys(platforms).length === 0) {
    throw new Error("Nenhuma plataforma assinada válida foi encontrada para gerar o latest.json.");
  }

  return {
    version: cleanVersion,
    notes: (releaseInfo?.body ?? "").trim(),
    pub_date: releaseInfo?.publishedAt || new Date().toISOString(),
    platforms,
  };
}

function collectSignatures(dirPath) {
  const signatures = {};
  const entries = readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      Object.assign(signatures, collectSignatures(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".sig")) {
      const installerName = basename(entry.name, ".sig");
      signatures[installerName] = readFileSync(fullPath, "utf8").trim();
    }
  }

  return signatures;
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const [assetsDir, releaseJsonPath, outputPath, versionArg, tagArg] = process.argv.slice(2);

  if (!assetsDir || !releaseJsonPath || !outputPath || !versionArg) {
    console.error(
      "Uso: node scripts/generate-latest-json.mjs <assets-dir> <release-info.json> <output-latest.json> <version> [tag]",
    );
    process.exit(1);
  }

  const releaseInfo = JSON.parse(readFileSync(releaseJsonPath, "utf8"));
  const signatures = collectSignatures(assetsDir);
  const manifest = buildLatestManifest({
    version: versionArg,
    tagName: tagArg,
    releaseInfo,
    signatures,
  });

  writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `latest.json gerado com sucesso para v${manifest.version} (${Object.keys(manifest.platforms).join(", ")}).`,
  );
}
