import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { ShieldCheck } from "lucide-react";
import { SshFileGrid, isNexusVaultFile, type SshFileGridProps } from "./SshFileGrid";
import { SshFileToolbar, type SshFileToolbarProps } from "./SshFileToolbar";
import {
  SshFileTree,
  type QuickAccessItem,
  type SshFileTreeProps,
  type TreeNode,
} from "./SshFileTree";
import type {
  SshEntry,
  SshFileAction,
  SshFileBrowserProps,
} from "@/hooks/providers/ssh/sshFsTypes";
import { useTranslation } from "react-i18next";

export interface SshFileBrowserInternalProps
  extends Omit<
    SshFileBrowserProps,
    "onNewFolder" | "onNewFile" | "initialPath"
  > {
  initialPath?: string;
  currentPath?: string;
  entries?: SshEntry[];
  isLoading?: boolean;
  treeNodes?: TreeNode[];
  treeRootPath?: string;
  quickAccess?: QuickAccessItem[];
  selectedTreePath?: string;
  openTreePath?: string;
  selectedEntry?: SshEntry | null;

  onNavigate?: (path: string) => void;
  onRefresh?: () => void;
  onGoBack?: () => void;
  onGoForward?: () => void;
  onGoUp?: () => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onSelectEntry?: (entry: SshEntry | null, multi?: boolean) => void;
  onNewFolder?: () => void;
  onNewFile?: () => void;
  onSearchChange?: (query: string) => void;
  onToggleTreeExpand?: (path: string, node: TreeNode) => void;
  onSelectionAction?: (action: SshFileAction) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;

  viewMode?: "grid" | "list";
  showTree?: boolean;
  showToolbar?: boolean;
  showFoldersOnlyToggle?: boolean;
  showVaultBanner?: boolean;
  contextMenuActions?: SshFileAction[];
  emptyMessage?: string;
  getIcon?: (entry: SshEntry) => React.ReactNode;
  getExtraInfo?: (entry: SshEntry) => { label: string; value: string }[];
  error?: string | null;
}

function getParentPath(path: string): string {
  const clean = path.trim().replace(/\/+$/, "") || "/";
  if (clean === "/") return "/";
  const idx = clean.lastIndexOf("/");
  return idx <= 0 ? "/" : clean.slice(0, idx);
}

function joinSshPath(basePath: string, name: string): string {
  const clean = basePath === "/" ? "" : basePath.replace(/\/+$/, "");
  return `${clean}/${name}` || "/";
}

export function SshFileBrowser({
  currentPath: controlledPath,
  entries: controlledEntries,
  isLoading: controlledLoading,
  treeNodes: controlledTreeNodes = [],
  treeRootPath = "/",
  quickAccess = [],
  selectedTreePath,
  openTreePath,
  selectedEntry: controlledSelectedEntry,
  error = null,

  onNavigate,
  onRefresh,
  onGoBack,
  onGoForward,
  onGoUp,
  canGoBack: controlledCanGoBack,
  canGoForward: controlledCanGoForward,
  onSelectEntry,
  onNewFolder,
  onNewFile,
  onSearchChange,
  onToggleTreeExpand,
  onSelectionAction,
  onFileOpen,
  onFileDownload,
  onFileDelete,
  onFileRename,
  onError,

  initialPath = "/",
  viewMode: initialViewMode = "list",
  showTree = true,
  showToolbar = true,
  showFoldersOnlyToggle = false,
  showVaultBanner = true,
  multiSelect = false,
  filesOnly = false,
  foldersOnly: initialFoldersOnly = false,
  contextMenuActions,
  height = "100%",
  className = "",
  emptyMessage,
  getIcon,
  getExtraInfo,
  onKeyDown,
}: SshFileBrowserInternalProps) {
  const { i18n, t } = useTranslation();
  const isEn = i18n.resolvedLanguage?.startsWith("en") ?? false;

  const isControlledPath = controlledPath !== undefined;
  const isControlledEntries = controlledEntries !== undefined;
  const isControlledLoading = controlledLoading !== undefined;
  const isControlledSelection = controlledSelectedEntry !== undefined;

  const [internalPath, setInternalPath] = useState(initialPath);
  const [internalViewMode, setInternalViewMode] = useState<"grid" | "list">(
    initialViewMode,
  );
  const [foldersOnlyFilter, setFoldersOnlyFilter] =
    useState(initialFoldersOnly);
  const [searchQuery, setSearchQuery] = useState("");
  const [internalSelectedEntry, setInternalSelectedEntry] =
    useState<SshEntry | null>(null);
  const [selectedEntries, setSelectedEntries] = useState<SshEntry[]>([]);
  const [history, setHistory] = useState<string[]>([
    controlledPath ?? initialPath,
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [editAddressTrigger, setEditAddressTrigger] = useState(0);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentPath = isControlledPath ? controlledPath : internalPath;
  const rawEntries = isControlledEntries ? controlledEntries : [];
  const isLoading = isControlledLoading ? controlledLoading : false;
  const selectedEntry = isControlledSelection
    ? controlledSelectedEntry
    : internalSelectedEntry;

  useEffect(() => {
    setSearchQuery("");
  }, [currentPath]);

  const hasVaultInCurrentDir = useMemo(
    () => rawEntries.some((entry) => isNexusVaultFile(entry)),
    [rawEntries],
  );

  const entries = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return rawEntries;
    return rawEntries.filter((entry) =>
      entry.name.toLowerCase().includes(query),
    );
  }, [rawEntries, searchQuery]);

  const handleNavigate = useCallback(
    (path: string, recordHistory = true) => {
      if (recordHistory && !onGoBack) {
        setHistory((prev) => {
          const next = prev.slice(0, historyIndex + 1);
          if (next[next.length - 1] !== path) {
            next.push(path);
          }
          setHistoryIndex(next.length - 1);
          return next;
        });
      }

      if (!isControlledPath) {
        setInternalPath(path);
      }
      if (!isControlledSelection) {
        setInternalSelectedEntry(null);
      }
      setSelectedEntries([]);
      onNavigate?.(path);
    },
    [
      historyIndex,
      isControlledPath,
      isControlledSelection,
      onGoBack,
      onNavigate,
    ],
  );

  const handleRefresh = useCallback(() => {
    onRefresh?.();
  }, [onRefresh]);

  const canGoBack = controlledCanGoBack ?? historyIndex > 0;
  const canGoForward =
    controlledCanGoForward ?? historyIndex < history.length - 1;
  const canGoUp = currentPath !== "/";

  const handleGoBack = useCallback(() => {
    if (onGoBack) {
      onGoBack();
      return;
    }
    if (historyIndex <= 0) return;
    const newIndex = historyIndex - 1;
    setHistoryIndex(newIndex);
    handleNavigate(history[newIndex], false);
  }, [history, historyIndex, handleNavigate, onGoBack]);

  const handleGoForward = useCallback(() => {
    if (onGoForward) {
      onGoForward();
      return;
    }
    if (historyIndex >= history.length - 1) return;
    const newIndex = historyIndex + 1;
    setHistoryIndex(newIndex);
    handleNavigate(history[newIndex], false);
  }, [history, historyIndex, handleNavigate, onGoForward]);

  const handleGoUp = useCallback(() => {
    if (onGoUp) {
      onGoUp();
      return;
    }
    if (currentPath === "/") return;
    handleNavigate(getParentPath(currentPath));
  }, [currentPath, handleNavigate, onGoUp]);

  const handleSelect = useCallback(
    (entry: SshEntry | null, multi = false) => {
      onSelectEntry?.(entry, multi);

      if (!isControlledSelection) {
        setInternalSelectedEntry(entry);
      }

      if (!entry) {
        setSelectedEntries([]);
        return;
      }

      if (multi && multiSelect) {
        setSelectedEntries((prev) => {
          const exists = prev.some((e) => e.name === entry.name);
          return exists
            ? prev.filter((e) => e.name !== entry.name)
            : [...prev, entry];
        });
      } else {
        setSelectedEntries([entry]);
      }
    },
    [isControlledSelection, multiSelect, onSelectEntry],
  );

  const handleDoubleClick = useCallback(
    (entry: SshEntry) => {
      const fullPath = joinSshPath(currentPath, entry.name);
      if (entry.is_dir) {
        handleNavigate(fullPath);
      } else {
        onFileOpen?.(entry, fullPath);
      }
    },
    [currentPath, handleNavigate, onFileOpen],
  );

  const handleAction = useCallback(
    (action: SshFileAction, entry?: SshEntry) => {
      const targetEntry = entry ?? selectedEntry;

      if (action === "refresh") {
        handleRefresh();
        onSelectionAction?.(action);
        return;
      }

      if (!targetEntry) {
        if (action === "new_folder") onNewFolder?.();
        if (action === "new_file") onNewFile?.();
        return;
      }

      const fullPath = joinSshPath(currentPath, targetEntry.name);

      switch (action) {
        case "open":
          if (targetEntry.is_dir) {
            handleNavigate(fullPath);
          } else {
            onFileOpen?.(targetEntry, fullPath);
          }
          break;
        case "download":
          onFileDownload?.(targetEntry, fullPath);
          break;
        case "delete":
          onFileDelete?.(targetEntry, fullPath);
          break;
        case "rename":
          onFileRename?.(targetEntry, fullPath, "");
          break;
        case "new_folder":
          onNewFolder?.();
          break;
        case "new_file":
          onNewFile?.();
          break;
        case "copy_path":
          void navigator.clipboard?.writeText(fullPath);
          break;
      }

      onSelectionAction?.(action);
    },
    [
      currentPath,
      handleNavigate,
      handleRefresh,
      onFileDelete,
      onFileDownload,
      onFileOpen,
      onFileRename,
      onNewFile,
      onNewFolder,
      onSelectionAction,
      selectedEntry,
    ],
  );

  const handleContextMenu = useCallback(
    (entry: SshEntry | null, event: React.MouseEvent) => {
      event.preventDefault();
      if (entry) handleSelect(entry, false);
    },
    [handleSelect],
  );

  const handleSearchChange = useCallback(
    (query: string) => {
      setSearchQuery(query);
      onSearchChange?.(query);
    },
    [onSearchChange],
  );

  const handleContainerKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setEditAddressTrigger((prev) => prev + 1);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === "INPUT" || targetTag === "TEXTAREA") return;

      onKeyDown?.(e);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        if (multiSelect && entries.length > 0) {
          setSelectedEntries(entries);
          if (!isControlledSelection) {
            setInternalSelectedEntry(entries[0]);
          }
        }
        return;
      }

      if (e.key === "Escape") {
        handleSelect(null);
        return;
      }

      if (e.key === "F5") {
        e.preventDefault();
        handleRefresh();
        return;
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        handleGoUp();
      }
    },
    [
      entries,
      handleGoUp,
      handleRefresh,
      handleSelect,
      isControlledSelection,
      multiSelect,
      onKeyDown,
    ],
  );

  const toolbarProps: SshFileToolbarProps = useMemo(
    () => ({
      currentPath,
      viewMode: internalViewMode,
      onViewModeChange: setInternalViewMode,
      onNavigate: (path) => handleNavigate(path),
      canGoBack,
      canGoForward,
      canGoUp,
      onGoBack: handleGoBack,
      onGoForward: handleGoForward,
      onGoUp: handleGoUp,
      onRefresh: handleRefresh,
      isRefreshing: isLoading,
      searchQuery,
      onSearchChange: handleSearchChange,
      searchInputRef,
      showSearch: true,
      foldersOnly: showFoldersOnlyToggle ? foldersOnlyFilter : undefined,
      onFoldersOnlyChange: showFoldersOnlyToggle
        ? setFoldersOnlyFilter
        : undefined,
      editAddressTrigger,
    }),
    [
      canGoBack,
      canGoForward,
      canGoUp,
      currentPath,
      editAddressTrigger,
      foldersOnlyFilter,
      handleGoBack,
      handleGoForward,
      handleGoUp,
      handleNavigate,
      handleRefresh,
      handleSearchChange,
      internalViewMode,
      isLoading,
      searchQuery,
      showFoldersOnlyToggle,
    ],
  );

  const gridProps: SshFileGridProps = useMemo(
    () => ({
      entries,
      currentPath,
      selectedEntry,
      selectedEntries,
      viewMode: internalViewMode,
      onSelect: handleSelect,
      onDoubleClick: handleDoubleClick,
      onAction: handleAction,
      onContextMenu: handleContextMenu,
      isLoading,
      operationLoading: {},
      filesOnly,
      foldersOnly: showFoldersOnlyToggle ? foldersOnlyFilter : initialFoldersOnly,
      multiSelect,
      contextMenuActions,
      getIcon,
      getExtraInfo,
      emptyMessage,
    }),
    [
      contextMenuActions,
      currentPath,
      emptyMessage,
      entries,
      filesOnly,
      foldersOnlyFilter,
      getExtraInfo,
      getIcon,
      handleAction,
      handleContextMenu,
      handleDoubleClick,
      handleSelect,
      initialFoldersOnly,
      internalViewMode,
      isLoading,
      multiSelect,
      selectedEntries,
      selectedEntry,
      showFoldersOnlyToggle,
    ],
  );

  const treeProps: SshFileTreeProps = useMemo(
    () => ({
      rootPath: treeRootPath,
      nodes: controlledTreeNodes,
      quickAccess,
      selectedPath: selectedTreePath ?? currentPath,
      openPath: openTreePath ?? currentPath,
      onNavigate: (path) => handleNavigate(path),
      onToggleExpand: onToggleTreeExpand,
      onAction: handleAction,
    }),
    [
      controlledTreeNodes,
      currentPath,
      handleAction,
      handleNavigate,
      onToggleTreeExpand,
      openTreePath,
      quickAccess,
      selectedTreePath,
      treeRootPath,
    ],
  );

  return (
    <div
      onKeyDown={handleContainerKeyDown}
      className={`flex h-full flex-col overflow-hidden border border-line bg-canvas ${className}`}
      style={{ height }}
      role="application"
      aria-label={isEn ? "SSH file browser" : "Navegador de arquivos SSH"}
    >
      {showToolbar && <SshFileToolbar {...toolbarProps} />}

      {error && (
        <div className="flex items-center justify-between gap-2 border-b border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs text-danger">
          <span className="truncate">{error}</span>
          {onError && (
            <button
              type="button"
              onClick={() => onError("")}
              className="shrink-0 cursor-pointer underline hover:opacity-80"
            >
              {t("common.dismiss")}
            </button>
          )}
        </div>
      )}

      {showVaultBanner && hasVaultInCurrentDir && (
        <div className="flex items-center gap-2 border-b border-green-500/30 bg-green-500/10 px-3 py-1.5 text-xs text-success">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>
            {isEn
              ? "Existing Nexus vault detected in this folder."
              : "Cofre Nexus existente detectado nesta pasta."}
          </span>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showTree && (
          <div className="hidden w-52 shrink-0 border-r border-line md:block">
            <SshFileTree {...treeProps} />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <SshFileGrid {...gridProps} />
        </div>
      </div>
    </div>
  );
}