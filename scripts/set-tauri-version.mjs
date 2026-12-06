import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const version = process.argv[2];

if (!version || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  console.error("Usage: npm run tauri:version -- <major.minor.patch>");
  process.exit(1);
}

const root = fileURLToPath(new URL("../", import.meta.url));
const paths = {
  config: join(root, "src-tauri", "tauri.conf.json"),
  manifest: join(root, "src-tauri", "Cargo.toml"),
  lock: join(root, "src-tauri", "Cargo.lock"),
};

function updateSectionVersion(content, header, packageName) {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === header);

  if (start === -1) {
    throw new Error(`Missing ${header} section.`);
  }

  let end = lines.findIndex(
    (line, index) => index > start && /^\s*\[/.test(line),
  );
  if (end === -1) end = lines.length;

  const section = lines.slice(start, end);
  if (
    packageName &&
    !section.some((line) => line.trim() === `name = "${packageName}"`)
  ) {
    throw new Error(`Package ${packageName} not found in ${header}.`);
  }

  const versionLines = [];
  for (let index = start + 1; index < end; index += 1) {
    if (/^\s*version\s*=\s*"[^"]+"\s*$/.test(lines[index])) {
      versionLines.push(index);
    }
  }

  if (versionLines.length !== 1) {
    throw new Error(`Expected one version in ${header}.`);
  }

  lines[versionLines[0]] = lines[versionLines[0]].replace(
    /^(\s*version\s*=\s*")[^"]+(".*)$/,
    `$1${version}$2`,
  );

  return lines.join(newline);
}

function updateLockVersion(content, packageName) {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const starts = [];

  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() === "[[package]]") starts.push(index);
  }

  const matchingStarts = starts.filter((start, position) => {
    const end = starts[position + 1] ?? lines.length;
    return lines
      .slice(start, end)
      .some((line) => line.trim() === `name = "${packageName}"`);
  });

  if (matchingStarts.length !== 1) {
    throw new Error(`Expected one ${packageName} package in Cargo.lock.`);
  }

  const start = matchingStarts[0];
  const position = starts.indexOf(start);
  const end = starts[position + 1] ?? lines.length;
  const versionLines = [];

  for (let index = start + 1; index < end; index += 1) {
    if (/^\s*version\s*=\s*"[^"]+"\s*$/.test(lines[index])) {
      versionLines.push(index);
    }
  }

  if (versionLines.length !== 1) {
    throw new Error(`Expected one ${packageName} version in Cargo.lock.`);
  }

  lines[versionLines[0]] = lines[versionLines[0]].replace(
    /^(\s*version\s*=\s*")[^"]+(".*)$/,
    `$1${version}$2`,
  );

  return lines.join(newline);
}

const config = JSON.parse(readFileSync(paths.config, "utf8"));
if (typeof config.version !== "string") {
  throw new Error("Missing version in tauri.conf.json.");
}
config.version = version;

const manifest = readFileSync(paths.manifest, "utf8");
const manifestLines = manifest.split(/\r?\n/);
const packageStart = manifestLines.findIndex(
  (line) => line.trim() === "[package]",
);
const packageEnd = manifestLines.findIndex(
  (line, index) => index > packageStart && /^\s*\[/.test(line),
);
const packageNameLine = manifestLines
  .slice(packageStart + 1, packageEnd === -1 ? undefined : packageEnd)
  .find((line) => /^\s*name\s*=\s*"[^"]+"\s*$/.test(line));

if (packageStart === -1 || !packageNameLine) {
  throw new Error("Could not read the package name from Cargo.toml.");
}

const packageName = packageNameLine.match(/"([^"]+)"/)[1];
const nextManifest = updateSectionVersion(manifest, "[package]", packageName);
const nextLock = updateLockVersion(
  readFileSync(paths.lock, "utf8"),
  packageName,
);

writeFileSync(paths.config, `${JSON.stringify(config, null, 2)}\n`);
writeFileSync(paths.manifest, nextManifest);
writeFileSync(paths.lock, nextLock);

console.log(`Updated Tauri and Cargo versions to ${version}.`);
