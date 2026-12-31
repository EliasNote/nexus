export const WSL_UNC_ROOT = "//wsl.localhost";

export function isWslHostSegment(
  segment: string,
): "wsl.localhost" | "wsl$" | null {
  const lower = segment.toLowerCase();
  if (lower === "wsl.localhost") return "wsl.localhost";
  if (lower === "wsl$") return "wsl$";
  return null;
}

export function normalizeSshPath(raw: string): string {
  const segments = raw
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean);

  if (segments.length === 0) return "/";

  const wslHost = isWslHostSegment(segments[0]);
  if (wslHost) {
    return segments.length === 1
      ? `//${wslHost}`
      : `//${wslHost}/${segments.slice(1).join("/")}`;
  }

  return `/${segments.join("/")}`;
}

export function isWslUncPath(path: string): boolean {
  const clean = normalizeSshPath(path);
  return (
    clean === "//wsl.localhost" ||
    clean.startsWith("//wsl.localhost/") ||
    clean === "//wsl$" ||
    clean.startsWith("//wsl$/")
  );
}

export function isWslUncRoot(path: string): boolean {
  const clean = normalizeSshPath(path);
  return clean === "//wsl.localhost" || clean === "//wsl$";
}

export function getSshRootPath(path: string): string {
  const clean = normalizeSshPath(path);
  if (clean === "//wsl.localhost" || clean.startsWith("//wsl.localhost/")) {
    return "//wsl.localhost";
  }
  if (clean === "//wsl$" || clean.startsWith("//wsl$/")) {
    return "//wsl$";
  }
  return "/";
}

export function joinSshPath(base: string, name: string): string {
  const cleanBase = normalizeSshPath(base);
  const cleanName = name.replace(/^[\\/]+|[\\/]+$/g, "");
  if (!cleanName) return cleanBase;
  return cleanBase === "/" ? `/${cleanName}` : `${cleanBase}/${cleanName}`;
}

export function getParentSshPath(path: string): string {
  const clean = normalizeSshPath(path);
  const root = getSshRootPath(clean);
  if (clean === root) return root;
  const idx = clean.lastIndexOf("/");
  if (root !== "/") {
    return idx <= 1 ? root : clean.slice(0, idx);
  }
  return idx <= 0 ? "/" : clean.slice(0, idx);
}
