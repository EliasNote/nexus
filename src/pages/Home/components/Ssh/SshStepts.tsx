import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  Eye,
  EyeClosed,
  Loader2,
  Server,
  ShieldCheck,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  createSshDir,
  deleteSshEntry,
  disconnectSsh,
  getSshHomeDir,
  getSshWslDistros,
  initialize,
  listSshDir,
  renameSshEntry,
  setSshPath,
} from "@/hooks/providers/ssh/sshSync";
import { useCloudStore } from "@/hooks/useCloudStore";
import { loadSettings, saveSettings } from "@/config/settingsStore";
import type {
  SshEntry,
  WslDistroInfo,
} from "@/hooks/providers/ssh/sshFsTypes";
import { SshFileBrowser } from "./SshFileBrowser";
import { isNexusVaultFile } from "./SshFileGrid";
import {
  entriesToTreeNodes,
  type QuickAccessItem,
  type TreeNode,
} from "./SshFileTree";
import {
  WSL_UNC_ROOT,
  getParentSshPath,
  getSshRootPath,
  isWslUncPath,
  isWslUncRoot,
  joinSshPath,
  normalizeSshPath,
} from "./sshPaths";

type Step = "config" | "loading" | "browser" | "error" | "success";

export const SshSteps = ({ onClose }: { onClose?: () => void }) => {
  const { t, i18n } = useTranslation();
  const isEn = i18n.resolvedLanguage?.startsWith("en") ?? false;

  const setActiveProvider = useCloudStore((state) => state.setActiveProvider);

  const [step, setStep] = useState<Step>("config");
  const [error, setError] = useState("");
  const [hostKeyFingerprint, setHostKeyFingerprint] = useState<string | null>(null);
  const [changedHostKeyFingerprint, setChangedHostKeyFingerprint] = useState<string | null>(null);

  // Formulário de conexão
  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [username, setUsername] = useState("");
  const [path, setPath] = useState("");
  const [password, setPassword] = useState("");
  const [keyPassphrase, setKeyPassphrase] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [privateKeyPath, setPrivateKeyPath] = useState("");
  const [connectedInitialPath, setConnectedInitialPath] = useState("/");
  const [remoteHomeDir, setRemoteHomeDir] = useState<string | null>(null);
  const [remoteWslDistros, setRemoteWslDistros] = useState<WslDistroInfo[]>([]);

  // Estado do navegador estilo Chrome
  const [browserPath, setBrowserPath] = useState("/");
  const [dirCache, setDirCache] = useState<Record<string, SshEntry[]>>({});
  const [expandedPaths, setExpandedPaths] = useState<Record<string, boolean>>(
    {},
  );
  const [loadingPaths, setLoadingPaths] = useState<Record<string, boolean>>({});
  const [browserLoading, setBrowserLoading] = useState(false);
  const [browserHistory, setBrowserHistory] = useState<string[]>([]);
  const [browserHistoryIndex, setBrowserHistoryIndex] = useState(-1);
  const [selectedEntry, setSelectedEntry] = useState<SshEntry | null>(null);
  const [isApplyingFolder, setIsApplyingFolder] = useState(false);

  const historyRef = useRef<{ list: string[]; index: number }>({
    list: [],
    index: -1,
  });
  const hasUnconfirmedSessionRef = useRef(false);

  const discardUnconfirmedSession = useCallback(() => {
    if (!hasUnconfirmedSessionRef.current) return;
    hasUnconfirmedSessionRef.current = false;
    void disconnectSsh().catch(() => {});
    if (useCloudStore.getState().activeProvider === "ssh") {
      setActiveProvider(null);
    }
  }, [setActiveProvider]);

  const handleCancelClose = useCallback(() => {
    discardUnconfirmedSession();
    onClose?.();
  }, [discardUnconfirmedSession, onClose]);

  useEffect(() => {
    const loadSavedConfig = async () => {
      const settings = await loadSettings();
      if (settings?.config) {
        setHost(settings.config.host ?? "");
        if (settings.config.port) {
          setPort(settings.config.port);
        }
        setUsername(settings.config.username ?? "");
        setPath(settings.config.path ?? "");
        setPrivateKeyPath(settings.config.privateKeyPath ?? "");
      }
    };
    void loadSavedConfig();
  }, []);

  const fetchDirectory = useCallback(async (targetPath: string) => {
    const normalized = normalizeSshPath(targetPath);
    setLoadingPaths((prev) => ({ ...prev, [normalized]: true }));

    try {
      const entries = await listSshDir(normalized);
      setDirCache((prev) => ({ ...prev, [normalized]: entries }));
      return entries;
    } finally {
      setLoadingPaths((prev) => ({ ...prev, [normalized]: false }));
    }
  }, []);

  const loadBrowserDir = useCallback(
    async (targetPath: string, pushHistory = true) => {
      const normalized = normalizeSshPath(targetPath);
      setBrowserLoading(true);
      setError("");

      try {
        await fetchDirectory(normalized);
        setBrowserPath(normalized);
        setSelectedEntry(null);

        const root = getSshRootPath(normalized);
        const relative = root === "/" ? normalized : normalized.slice(root.length);
        const parts = relative.split("/").filter(Boolean);
        setExpandedPaths((prev) => {
          const next = { ...prev };
          let acc = root === "/" ? "" : root;
          for (const part of parts.slice(0, -1)) {
            acc += `/${part}`;
            next[acc] = true;
          }
          return next;
        });

        if (pushHistory) {
          const { list, index } = historyRef.current;
          const sliced = list.slice(0, index + 1);
          if (sliced[sliced.length - 1] !== normalized) {
            sliced.push(normalized);
          }
          const nextIndex = sliced.length - 1;
          historyRef.current = { list: sliced, index: nextIndex };
          setBrowserHistory(sliced);
          setBrowserHistoryIndex(nextIndex);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : String(err ?? "");
        setError(`${t("ssh.errorListing")}: ${message}`);
      } finally {
        setBrowserLoading(false);
      }
    },
    [fetchDirectory, t],
  );

  const connectSSH = async (e?: React.SubmitEvent<HTMLFormElement>, trustedFingerprint?: string) => {
    e?.preventDefault();
    setError("");

    const trimmedHost = host.trim();
    const trimmedPort = port.trim();
    const trimmedUser = username.trim();
    const rawTrimmedPath = path.trim();
    const hasCustomPath = rawTrimmedPath.length > 0;
    const isTildePath =
      rawTrimmedPath === "~" ||
      rawTrimmedPath.startsWith("~/") ||
      rawTrimmedPath.startsWith("~\\");
    const normalizedCustomPath = hasCustomPath
      ? normalizeSshPath(rawTrimmedPath)
      : ".";
    const startsAtWslRoot =
      hasCustomPath && !isTildePath && isWslUncRoot(normalizedCustomPath);
    const initialPath = !hasCustomPath || startsAtWslRoot
      ? "."
      : isTildePath
        ? rawTrimmedPath
        : normalizedCustomPath;

    if (!trimmedHost || !trimmedUser) {
      setError(t("ssh.errorFields"));
      return;
    }

    const config = {
      host: trimmedHost,
      port: trimmedPort,
      username: trimmedUser,
      path: initialPath,
      password: password || undefined,
      keyPassphrase: keyPassphrase || undefined,
      privateKeyPath: privateKeyPath.trim() || undefined,
    };

    let startPath: string;
    try {
      setStep("loading");
      await initialize(config, trustedFingerprint);
      hasUnconfirmedSessionRef.current = true;

      const [resolvedHome, detectedWslDistros] = await Promise.all([
        getSshHomeDir(),
        getSshWslDistros(),
      ]);
      const normalizedHome = resolvedHome ? normalizeSshPath(resolvedHome) : null;
      if (!hasCustomPath) {
        startPath = normalizedHome ?? "/";
      } else if (startsAtWslRoot) {
        startPath = normalizedCustomPath;
      } else if (isTildePath) {
        const suffix = rawTrimmedPath.slice(1).replace(/^[\\/]+/, "");
        startPath = suffix
          ? joinSshPath(normalizedHome ?? "/", suffix)
          : (normalizedHome ?? "/");
      } else {
        startPath = initialPath;
      }

      const initialDirCache: Record<string, SshEntry[]> =
        detectedWslDistros.length > 0
          ? {
              [WSL_UNC_ROOT]: detectedWslDistros.map((distro) => ({
                name: distro.name,
                is_dir: true,
              })),
            }
          : {};

      setRemoteHomeDir(normalizedHome);
      setRemoteWslDistros(detectedWslDistros);
      setConnectedInitialPath(
        startsAtWslRoot ? (normalizedHome ?? "/") : startPath,
      );
      setDirCache(initialDirCache);
      setExpandedPaths({});
      historyRef.current = { list: [], index: -1 };
      setBrowserHistory([]);
      setBrowserHistoryIndex(-1);
      setStep("browser");
    } catch (err) {
      if (hasUnconfirmedSessionRef.current) {
        hasUnconfirmedSessionRef.current = false;
        void disconnectSsh().catch(() => {});
      }
      const detail = err instanceof Error ? err.message : String(err ?? "");
      if (detail.startsWith("HOST_KEY_UNKNOWN:")) {
        setHostKeyFingerprint(detail.slice("HOST_KEY_UNKNOWN:".length));
        setStep("config");
        return;
      }
      if (detail.startsWith("HOST_KEY_CHANGED:")) {
        setChangedHostKeyFingerprint(detail.slice("HOST_KEY_CHANGED:".length));
        setStep("config");
        return;
      }
      setError(detail || t("ssh.errorConnection"));
      setStep("error");
      return;
    }

    try {
      await fetchDirectory("/");
    } catch {
      // Caso o servidor restrinja "/", a navegação inicia normalmente na pasta inicial
    }

    await loadBrowserDir(startPath, true);
  };

  const handleGoBack = useCallback(() => {
    if (browserHistoryIndex <= 0) return;
    const nextIndex = browserHistoryIndex - 1;
    const target = browserHistory[nextIndex];
    historyRef.current = { list: browserHistory, index: nextIndex };
    setBrowserHistoryIndex(nextIndex);
    void loadBrowserDir(target, false);
  }, [browserHistory, browserHistoryIndex, loadBrowserDir]);

  const handleGoForward = useCallback(() => {
    if (browserHistoryIndex >= browserHistory.length - 1) return;
    const nextIndex = browserHistoryIndex + 1;
    const target = browserHistory[nextIndex];
    historyRef.current = { list: browserHistory, index: nextIndex };
    setBrowserHistoryIndex(nextIndex);
    void loadBrowserDir(target, false);
  }, [browserHistory, browserHistoryIndex, loadBrowserDir]);

  const handleGoUp = useCallback(() => {
    const root = getSshRootPath(browserPath);
    if (browserPath === root) return;
    void loadBrowserDir(getParentSshPath(browserPath), true);
  }, [browserPath, loadBrowserDir]);

  const handleToggleTreeExpand = useCallback(
    async (targetPath: string, node: TreeNode) => {
      const nextExpanded = Boolean(node.expanded);
      setExpandedPaths((prev) => ({ ...prev, [targetPath]: nextExpanded }));

      if (nextExpanded && !dirCache[targetPath]) {
        try {
          await fetchDirectory(targetPath);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err ?? "");
          setError(`${t("ssh.errorListing")}: ${message}`);
        }
      }
    },
    [dirCache, fetchDirectory, t],
  );

  const handleCreateFolder = useCallback(
    async (parentPath: string, folderName: string) => {
      const normalizedParent = normalizeSshPath(parentPath);
      await createSshDir(normalizedParent, folderName);
      const updated = await fetchDirectory(normalizedParent);
      const created = updated.find(
        (item) => item.is_dir && item.name === folderName.trim(),
      );
      if (created && normalizedParent === browserPath) {
        setSelectedEntry(created);
      }
    },
    [browserPath, fetchDirectory],
  );

  const handleRenameEntry = useCallback(
    async (parentPath: string, entry: SshEntry, newName: string) => {
      const normalizedParent = normalizeSshPath(parentPath);
      const finalName = await renameSshEntry(
        normalizedParent,
        entry.name,
        newName,
      );
      if (entry.is_dir) {
        const oldFullPath = joinSshPath(normalizedParent, entry.name);
        setDirCache((prev) => {
          const next: Record<string, SshEntry[]> = {};
          for (const [k, v] of Object.entries(prev)) {
            if (k !== oldFullPath && !k.startsWith(`${oldFullPath}/`)) {
              next[k] = v;
            }
          }
          return next;
        });
      }
      const updated = await fetchDirectory(normalizedParent);
      const renamed = updated.find((item) => item.name === finalName);
      if (normalizedParent === browserPath) {
        setSelectedEntry(renamed ?? null);
      }
    },
    [browserPath, fetchDirectory],
  );

  const handleDeleteEntry = useCallback(
    async (parentPath: string, entry: SshEntry) => {
      const normalizedParent = normalizeSshPath(parentPath);
      await deleteSshEntry(normalizedParent, entry.name, entry.is_dir);
      if (entry.is_dir) {
        const deletedFullPath = joinSshPath(normalizedParent, entry.name);
        setDirCache((prev) => {
          const next: Record<string, SshEntry[]> = {};
          for (const [k, v] of Object.entries(prev)) {
            if (k !== deletedFullPath && !k.startsWith(`${deletedFullPath}/`)) {
              next[k] = v;
            }
          }
          return next;
        });
      }
      await fetchDirectory(normalizedParent);
      if (normalizedParent === browserPath && selectedEntry?.name === entry.name) {
        setSelectedEntry(null);
      }
    },
    [browserPath, fetchDirectory, selectedEntry],
  );

  const activeWslRoot = useMemo<string | undefined>(() => {
    if (isWslUncPath(browserPath)) {
      return getSshRootPath(browserPath);
    }
    return remoteWslDistros.length > 0 ? WSL_UNC_ROOT : undefined;
  }, [browserPath, remoteWslDistros]);

  const quickAccess = useMemo<QuickAccessItem[]>(() => {
    const items: QuickAccessItem[] = [];
    const trimmedUser = username.trim();

    if (
      connectedInitialPath &&
      connectedInitialPath !== "/" &&
      !isWslUncRoot(connectedInitialPath)
    ) {
      items.push({
        label: isEn ? "Initial folder" : "Pasta inicial",
        path: connectedInitialPath,
        icon: "vault",
      });
    }
    if (remoteHomeDir && remoteHomeDir !== connectedInitialPath) {
      items.push({
        label: trimmedUser || "Home",
        path: remoteHomeDir,
        icon: "home",
      });
    }
    for (const distro of remoteWslDistros) {
      if (distro.homePath && distro.homePath !== connectedInitialPath) {
        items.push({
          label: `${distro.name} (Home)`,
          path: distro.homePath,
          icon: "wsl",
        });
      }
    }
    if (activeWslRoot) {
      items.push({
        label: "Linux (WSL)",
        path: activeWslRoot,
        icon: "wsl",
      });
    }
    items.push({
      label: isEn ? "System root" : "Raiz do servidor",
      path: "/",
      icon: "root",
    });

    return items;
  }, [
    activeWslRoot,
    connectedInitialPath,
    isEn,
    remoteHomeDir,
    remoteWslDistros,
    username,
  ]);

  const buildBranchForRoot = useCallback(
    (rootPath: string): TreeNode[] => {
      const normalizedBrowser = normalizeSshPath(browserPath);
      const browserBelongsToRoot = getSshRootPath(normalizedBrowser) === rootPath;

      const buildBranch = (parentPath: string): TreeNode[] => {
        const cached = dirCache[parentPath];
        const map = new Map<string, SshEntry>();

        if (cached) {
          for (const entry of cached) {
            if (entry.is_dir) map.set(entry.name, entry);
          }
        }

        if (browserBelongsToRoot && normalizedBrowser !== rootPath) {
          const prefix = parentPath === "/" ? "" : parentPath;
          if (parentPath === rootPath || normalizedBrowser.startsWith(`${prefix}/`)) {
            const rest = normalizedBrowser.slice(prefix.length).replace(/^\//, "");
            const nextSegment = rest.split("/")[0];
            if (nextSegment && !map.has(nextSegment)) {
              map.set(nextSegment, { name: nextSegment, is_dir: true });
            }
          }
        }

        return entriesToTreeNodes(Array.from(map.values()), parentPath).map(
          (baseNode) => {
            const expanded = Boolean(expandedPaths[baseNode.path]);
            const hasCache = Boolean(dirCache[baseNode.path]);
            const children = expanded ? buildBranch(baseNode.path) : undefined;
            const hasSubdirs = hasCache
              ? dirCache[baseNode.path].some((e) => e.is_dir)
              : true;

            return {
              ...baseNode,
              expanded,
              loading: Boolean(loadingPaths[baseNode.path]),
              hasChildren: hasSubdirs,
              children,
            };
          },
        );
      };

      return buildBranch(rootPath);
    },
    [browserPath, dirCache, expandedPaths, loadingPaths],
  );

  const treeNodes = useMemo<TreeNode[]>(
    () => buildBranchForRoot("/"),
    [buildBranchForRoot],
  );

  const wslTreeNodes = useMemo<TreeNode[] | undefined>(
    () => (activeWslRoot ? buildBranchForRoot(activeWslRoot) : undefined),
    [activeWslRoot, buildBranchForRoot],
  );

  const confirmAndSaveFolder = async (finalRawPath: string) => {
    const finalPath = normalizeSshPath(finalRawPath);
    setIsApplyingFolder(true);
    setError("");

    const finalConfig = {
      host: host.trim(),
      port: port.trim(),
      username: username.trim(),
      path: finalPath,
      password: password || undefined,
      keyPassphrase: keyPassphrase || undefined,
      privateKeyPath: privateKeyPath.trim() || undefined,
    };

    try {
      await setSshPath(finalPath);

      await saveSettings("ssh", null, finalConfig);
      hasUnconfirmedSessionRef.current = false;
      setActiveProvider("ssh");
      setPath(finalPath);
      setStep("success");

      setTimeout(() => {
        onClose?.();
      }, 600);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err ?? "");
      setError(detail || t("ssh.errorConnection"));
    } finally {
      setIsApplyingFolder(false);
    }
  };

  const selectedFolderPath =
    selectedEntry && selectedEntry.is_dir
      ? joinSshPath(browserPath, selectedEntry.name)
      : null;

  const destinationPath = selectedFolderPath ?? browserPath;
  const isCurrentPathVirtualWslRoot = isWslUncRoot(browserPath);
  const currentEntries = dirCache[browserPath] ?? [];
  const hasVaultInCurrent =
    !isCurrentPathVirtualWslRoot &&
    currentEntries.some((entry) => isNexusVaultFile(entry));

  return (
    <div className="home-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        className={`home-neutral-surface flex w-full flex-col overflow-hidden border border-line bg-surface-low text-primary shadow-2xl ${
          step === "browser" ? "ssh-browser-theme h-[min(640px,88vh)] max-w-4xl light:shadow-xl" : "max-w-md"
        }`}
      >
        {changedHostKeyFingerprint && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="ssh-host-key-changed-title">
            <div className="w-full max-w-md border border-line-strong bg-surface p-5 text-primary shadow-2xl">
              <div className="flex items-center gap-2 text-danger">
                <AlertCircle size={20} />
                <h3 id="ssh-host-key-changed-title" className="font-bold">{t("ssh.hostKeyChangedTitle")}</h3>
              </div>
              <p className="mt-3 text-sm text-muted">
                {isEn
                  ? `The key presented by ${host}:${port} differs from the saved key. This can indicate a man-in-the-middle attack or a server reinstall. Only replace the saved key if you verified this fingerprint with your server administrator.`
                  : `A chave apresentada por ${host}:${port} é diferente da chave salva. Isso pode indicar interceptação de rede (MITM) ou reinstalação do servidor. Só atualize a chave se tiver confirmado esta fingerprint com o administrador.`}
              </p>
              <details className="mt-3 text-xs text-muted">
                <summary className="cursor-pointer">{isEn ? "Technical details" : "Detalhes técnicos"}</summary>
                <p className="mt-2">{host}:{port}</p>
                <code className="mt-2 block break-all border border-line bg-surface-low p-3">SHA256 (hex): {changedHostKeyFingerprint}</code>
              </details>
              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const fingerprint = changedHostKeyFingerprint;
                    setChangedHostKeyFingerprint(null);
                    void connectSSH(undefined, fingerprint);
                  }}
                  className="cursor-pointer border border-red-500/60 bg-red-500/10 px-3 py-2 text-xs font-bold text-danger transition-colors hover:bg-red-500/20"
                >
                  {isEn ? "Trust new key and update" : "Confiar na nova chave e atualizar"}
                </button>
                <button
                  type="button"
                  onClick={() => setChangedHostKeyFingerprint(null)}
                  className="cursor-pointer bg-brand px-3.5 py-2 text-xs font-bold text-white"
                >
                  {isEn ? "Cancel" : "Cancelar"}
                </button>
              </div>
            </div>
          </div>
        )}
        {hostKeyFingerprint && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="ssh-host-key-title">
            <div className="w-full max-w-md border border-line-strong bg-surface p-5 text-primary shadow-2xl">
              <div className="flex items-center gap-2 text-warning"><ShieldCheck size={20} /><h3 id="ssh-host-key-title" className="font-bold">{isEn ? "Unknown SSH host key" : "Chave SSH desconhecida"}</h3></div>
              <p className="mt-3 text-sm text-muted">{isEn ? `First connection to ${host}:${port}. Verify this fingerprint with your server administrator before trusting it.` : `Primeira conexão com ${host}:${port}. Confirme esta impressão digital com o administrador antes de confiar.`}</p>
              <details className="mt-3 text-xs text-muted">
                <summary className="cursor-pointer">{isEn ? "Technical details" : "Detalhes técnicos"}</summary>
                <p className="mt-2">{host}:{port}</p>
                <code className="mt-2 block break-all border border-line bg-surface-low p-3">SHA256 (hex): {hostKeyFingerprint}</code>
              </details>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setHostKeyFingerprint(null)} className="cursor-pointer border border-line-strong px-3 py-2 text-sm">{isEn ? "Cancel" : "Cancelar"}</button>
                <button type="button" onClick={() => { const fingerprint = hostKeyFingerprint; setHostKeyFingerprint(null); void connectSSH(undefined, fingerprint); }} className="cursor-pointer bg-brand px-3 py-2 text-sm font-bold text-white">{isEn ? "Continue to this server" : "Conectar a este servidor"}</button>
              </div>
            </div>
          </div>
        )}
        {/* Cabeçalho do modal */}
        <div className="flex shrink-0 items-center justify-between border-b border-line bg-surface px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Server size={18} className="shrink-0 text-brand" />
            <h2 className="truncate text-sm font-bold uppercase tracking-wide">
              {t("ssh.title")}
            </h2>
            {step === "browser" && host && username && (
              <span className="hidden truncate border border-line-strong bg-surface-low px-2 py-0.5 text-[11px] text-muted sm:inline-block">
                {username}@{host}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {step === "browser" && (
              <button
                type="button"
                onClick={() => {
                  discardUnconfirmedSession();
                  setStep("config");
                  setError("");
                }}
                aria-label={t("ssh.backToConfig")}
                className="flex cursor-pointer items-center gap-1 px-2 py-1 text-xs text-muted transition-colors hover:bg-surface-raised hover:text-primary"
                title={t("ssh.backToConfig")}
              >
                <ChevronLeft size={15} />
                <span className="hidden sm:inline">{t("ssh.backToConfig")}</span>
              </button>
            )}
            {step !== "loading" && step !== "success" && (
              <button
                type="button"
                onClick={handleCancelClose}
                aria-label={t("ssh.close")}
                className="cursor-pointer p-1 text-muted transition-colors hover:bg-surface-raised hover:text-primary"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        {/* Etapa 1: Configuração SSH */}
        {step === "config" && (
          <form onSubmit={connectSSH} className="space-y-3.5 overflow-y-auto p-5">
            <p className="text-xs leading-relaxed text-muted">
              {t("ssh.configHint")}
            </p>

            <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-muted">
                  Host *
                </label>
                <input
                  value={host}
                  onChange={(event) => setHost(event.target.value)}
                  placeholder={t("ssh.host")}
                  autoFocus
                  className="w-full border border-line-strong bg-surface px-3 py-2.5 text-sm text-primary outline-none placeholder:text-faint focus:border-line-focus"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-muted">
                  {t("ssh.port")}
                </label>
                <input
                  value={port}
                  onChange={(event) => setPort(event.target.value)}
                  type="number"
                  min="1"
                  placeholder="22"
                  aria-label={t("ssh.port")}
                  className="w-full border border-line-strong bg-surface px-3 py-2.5 text-sm text-primary outline-none placeholder:text-faint focus:border-line-focus"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted">
                {t("ssh.username")} *
              </label>
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder={t("ssh.username")}
                className="w-full border border-line-strong bg-surface px-3 py-2.5 text-sm text-primary outline-none placeholder:text-faint focus:border-line-focus"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium uppercase tracking-wider text-muted">
                {isEn ? "Initial directory (optional)" : "Pasta inicial (opcional)"}
              </label>
              <input
                value={path}
                onChange={(event) => setPath(event.target.value)}
                placeholder={
                  isEn
                    ? "Example: /home/user/.nexus"
                    : "Exemplo: /home/usuario/.nexus"
                }
                className="w-full border border-line-strong bg-surface px-3 py-2.5 text-sm text-primary outline-none placeholder:text-faint focus:border-line-focus"
              />
              <p className="text-[11px] text-faint">
                {isEn
                  ? "Leave empty to open a remote file browser after connecting"
                  : "Deixe vazio para abrir o navegador de arquivos remoto após conectar"}
              </p>
            </div>

            <div className="pt-1">
              <div className="mb-1 flex items-center gap-3">
                <div className="h-px flex-1 bg-line" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                  {t("ssh.optionalAuth")}
                </span>
                <div className="h-px flex-1 bg-line" />
              </div>
              <p className="text-center text-[11px] text-faint">
                {t("ssh.optionalHint")}
              </p>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium uppercase tracking-wider text-muted">
                {isEn ? "Password (optional)" : "Senha (opcional)"}
              </label>
              <div className="relative flex items-center border border-line-strong bg-surface focus-within:border-line-focus">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={t("ssh.password")}
                  className="w-full bg-transparent px-3 py-2.5 text-sm text-primary outline-none placeholder:text-faint"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="cursor-pointer border-l border-line px-3 py-2.5 text-muted hover:bg-surface-raised hover:text-primary"
                  aria-label={t("ssh.password")}
                >
                  {showPassword ? <Eye size={16} /> : <EyeClosed size={16} />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium uppercase tracking-wider text-muted">
                {isEn ? "Private key path (optional)" : "Caminho da chave privada (opcional)"}
              </label>
              <input
                value={privateKeyPath}
                onChange={(event) => setPrivateKeyPath(event.target.value)}
                placeholder={
                  isEn
                    ? "Example: C:\\Users\\user\\.ssh\\id_ed25519"
                    : "Exemplo: C:\\Users\\usuario\\.ssh\\id_ed25519"
                }
                className="w-full border border-line-strong bg-surface px-3 py-2.5 text-sm text-primary outline-none placeholder:text-faint focus:border-line-focus"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium uppercase tracking-wider text-muted">
                {isEn ? "Private key passphrase (optional)" : "Frase secreta da chave (opcional)"}
              </label>
              <input
                type="password"
                value={keyPassphrase}
                onChange={(event) => setKeyPassphrase(event.target.value)}
                placeholder={isEn ? "Stored in the system credential manager" : "Salva no gerenciador seguro do sistema"}
                className="w-full border border-line-strong bg-surface px-3 py-2.5 text-sm text-primary outline-none placeholder:text-faint focus:border-line-focus"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 border border-red-500/50 bg-red-500/10 p-2.5 text-xs text-danger">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="home-primary-action w-full cursor-pointer bg-brand px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-blue-700"
            >
              {t("ssh.configure")}
            </button>
          </form>
        )}

        {/* Etapa 2: Conectando */}
        {step === "loading" && (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-14">
            <Loader2 className="animate-spin text-brand" size={32} />
            <p className="text-sm text-secondary">{t("ssh.loading")}</p>
          </div>
        )}

        {/* Etapa 3: File Explorer estilo Chrome voltado ao Nexus */}
        {step === "browser" && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1">
              <SshFileBrowser
                currentPath={browserPath}
                entries={currentEntries}
                isLoading={browserLoading}
                treeNodes={treeNodes}
                treeRootPath="/"
                wslTreeNodes={wslTreeNodes}
                wslTreeRootPath={activeWslRoot}
                quickAccess={quickAccess}
                selectedTreePath={browserPath}
                openTreePath={browserPath}
                selectedEntry={selectedEntry}
                viewMode="list"
                showTree={true}
                showToolbar={true}
                showFoldersOnlyToggle={true}
                showVaultBanner={true}
                multiSelect={false}
                contextMenuActions={[
                  "open",
                  "new_folder",
                  "rename",
                  "delete",
                  "copy_path",
                  "refresh",
                ]}
                canGoBack={browserHistoryIndex > 0}
                canGoForward={browserHistoryIndex < browserHistory.length - 1}
                onGoBack={handleGoBack}
                onGoForward={handleGoForward}
                onGoUp={handleGoUp}
                onNavigate={(nextPath) => void loadBrowserDir(nextPath, true)}
                onRefresh={() => void loadBrowserDir(browserPath, false)}
                onSelectEntry={(entry) => setSelectedEntry(entry)}
                onToggleTreeExpand={handleToggleTreeExpand}
                onCreateFolder={handleCreateFolder}
                onRenameEntry={handleRenameEntry}
                onDeleteEntry={handleDeleteEntry}
                error={error || null}
                onError={(msg) => setError(msg)}
                className="border-0"
              />
            </div>

            {/* Rodapé estilo File Picker do Chrome */}
            <div className="flex shrink-0 flex-col gap-3 border-t border-line bg-surface px-4 py-3 light:bg-surface-low sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-faint">
                    {isEn ? "Vault folder:" : "Pasta do cofre:"}
                  </span>
                  {hasVaultInCurrent && !selectedFolderPath && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-success">
                      <ShieldCheck className="h-3 w-3" />
                      nexus-vault.json
                    </span>
                  )}
                </div>
                <p
                  className="truncate text-xs font-bold text-primary"
                  title={destinationPath}
                >
                  {isCurrentPathVirtualWslRoot && !selectedFolderPath
                    ? isEn
                      ? "Select a WSL distribution"
                      : "Selecione uma distribuição WSL"
                    : destinationPath}
                </p>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCancelClose}
                  disabled={isApplyingFolder}
                  className="cursor-pointer border border-line-strong bg-surface-low px-3.5 py-2 text-xs font-bold text-secondary transition-colors hover:border-line-focus hover:bg-surface-raised hover:text-primary disabled:opacity-50 light:bg-surface"
                >
                  {t("dashboard.cancel")}
                </button>

                {selectedFolderPath ? (
                  <>
                    {!isCurrentPathVirtualWslRoot && (
                      <button
                        type="button"
                        onClick={() => void confirmAndSaveFolder(browserPath)}
                        disabled={isApplyingFolder || browserLoading}
                        className="cursor-pointer border border-line-strong bg-surface-low px-3.5 py-2 text-xs font-bold text-primary transition-colors hover:border-line-focus hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-50 light:bg-surface"
                      >
                        {t("ssh.useThisFolder")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void confirmAndSaveFolder(destinationPath)}
                      disabled={isApplyingFolder || browserLoading}
                      className="home-primary-action flex cursor-pointer items-center gap-1.5 bg-brand px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {isApplyingFolder && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {t("ssh.selectFolder")}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void confirmAndSaveFolder(browserPath)}
                    disabled={
                      isApplyingFolder ||
                      browserLoading ||
                      isCurrentPathVirtualWslRoot
                    }
                    className="home-primary-action flex cursor-pointer items-center gap-1.5 bg-brand px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isApplyingFolder && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {t("ssh.useThisFolder")}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Etapa 4: Erro */}
        {step === "error" && (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <AlertCircle className="text-danger" size={40} />
            <h3 className="mt-4 text-base font-bold">
              {t("ssh.connectionFailed")}
            </h3>
            <p className="mt-2 max-w-sm break-words text-xs text-muted">
              {error || t("ssh.errorConnection")}
            </p>
            <button
              type="button"
              onClick={() => {
                setStep("config");
                setError("");
              }}
              className="home-primary-action mt-6 cursor-pointer bg-brand px-6 py-2.5 text-xs font-bold text-white hover:bg-blue-700"
            >
              {t("ssh.tryAgain")}
            </button>
          </div>
        )}

        {/* Etapa 5: Sucesso */}
        {step === "success" && (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center border border-green-500/40 bg-green-500/15">
              <Check size={28} className="text-success" />
            </div>
            <h3 className="mt-4 text-base font-bold">
              {t("ssh.connectedSuccess")}
            </h3>
            <p className="mt-2 max-w-sm break-all text-xs text-muted">
              {t("ssh.folderSelected", { path })}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
