import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { AlertCircle, FolderPlus, Loader2, Pencil, ShieldCheck, Trash2 } from "lucide-react";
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
import {
  getParentSshPath,
  getSshRootPath,
  isWslUncRoot,
  joinSshPath,
} from "./sshPaths";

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
  wslTreeNodes?: TreeNode[];
  wslTreeRootPath?: string;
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
  onCreateFolder?: (parentPath: string, folderName: string) => Promise<void>;
  onRenameEntry?: (
    parentPath: string,
    entry: SshEntry,
    newName: string,
  ) => Promise<void>;
  onDeleteEntry?: (parentPath: string, entry: SshEntry) => Promise<void>;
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

export function SshFileBrowser({
  currentPath: controlledPath,
  entries: controlledEntries,
  isLoading: controlledLoading,
  treeNodes: controlledTreeNodes = [],
  treeRootPath = "/",
  wslTreeNodes: controlledWslTreeNodes,
  wslTreeRootPath,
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
  onCreateFolder,
  onRenameEntry,
  onDeleteEntry,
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
  const [dialogState, setDialogState] = useState<
    | { mode: "new_folder" }
    | { mode: "rename"; entry: SshEntry }
    | { mode: "delete"; entry: SshEntry }
    | null
  >(null);
  const [dialogInput, setDialogInput] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [dialogSubmitting, setDialogSubmitting] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const dialogInputRef = useRef<HTMLInputElement>(null);

  const currentPath = isControlledPath ? controlledPath : internalPath;
  const isReadOnlyDirectory = isWslUncRoot(currentPath);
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
  const currentRootPath = getSshRootPath(currentPath);
  const canGoUp = currentPath !== currentRootPath;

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
    if (currentPath === currentRootPath) return;
    handleNavigate(getParentSshPath(currentPath));
  }, [currentPath, currentRootPath, handleNavigate, onGoUp]);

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

  useEffect(() => {
    if (dialogState && dialogState.mode !== "delete") {
      const id = requestAnimationFrame(() => {
        dialogInputRef.current?.focus();
        dialogInputRef.current?.select();
      });
      return () => cancelAnimationFrame(id);
    }
  }, [dialogState]);

  const openNewFolderDialog = useCallback(() => {
    if (isReadOnlyDirectory) return;
    if (onCreateFolder) {
      setDialogInput("");
      setDialogError("");
      setDialogState({ mode: "new_folder" });
    } else {
      onNewFolder?.();
    }
  }, [isReadOnlyDirectory, onCreateFolder, onNewFolder]);

  const openRenameDialog = useCallback(
    (target: SshEntry) => {
      if (isReadOnlyDirectory) return;
      if (onRenameEntry) {
        setDialogInput(target.name);
        setDialogError("");
        setDialogState({ mode: "rename", entry: target });
      } else {
        onFileRename?.(target, joinSshPath(currentPath, target.name), "");
      }
    },
    [currentPath, isReadOnlyDirectory, onFileRename, onRenameEntry],
  );

  const openDeleteDialog = useCallback(
    (target: SshEntry) => {
      if (isReadOnlyDirectory) return;
      if (onDeleteEntry) {
        setDialogError("");
        setDialogState({ mode: "delete", entry: target });
      } else {
        void onFileDelete?.(target, joinSshPath(currentPath, target.name));
      }
    },
    [currentPath, isReadOnlyDirectory, onDeleteEntry, onFileDelete],
  );

  const closeDialog = useCallback(() => {
    if (dialogSubmitting) return;
    setDialogState(null);
    setDialogError("");
  }, [dialogSubmitting]);

  const submitDialog = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!dialogState || dialogSubmitting) return;

      setDialogError("");
      setDialogSubmitting(true);
      try {
        if (dialogState.mode === "new_folder" && onCreateFolder) {
          const trimmed = dialogInput.trim();
          if (!trimmed) {
            setDialogError(
              isEn ? "Enter a folder name." : "Informe o nome da pasta.",
            );
            setDialogSubmitting(false);
            return;
          }
          await onCreateFolder(currentPath, trimmed);
        } else if (dialogState.mode === "rename" && onRenameEntry) {
          const trimmed = dialogInput.trim();
          if (!trimmed) {
            setDialogError(
              isEn ? "Enter a new name." : "Informe o novo nome.",
            );
            setDialogSubmitting(false);
            return;
          }
          await onRenameEntry(currentPath, dialogState.entry, trimmed);
        } else if (dialogState.mode === "delete" && onDeleteEntry) {
          await onDeleteEntry(currentPath, dialogState.entry);
        }
        setDialogState(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err ?? "");
        setDialogError(msg || (isEn ? "Operation failed." : "Falha na operação."));
      } finally {
        setDialogSubmitting(false);
      }
    },
    [
      currentPath,
      dialogInput,
      dialogState,
      dialogSubmitting,
      isEn,
      onCreateFolder,
      onDeleteEntry,
      onRenameEntry,
    ],
  );

  const handleAction = useCallback(
    (action: SshFileAction, entry?: SshEntry) => {
      const targetEntry = entry ?? selectedEntry;

      if (action === "refresh") {
        handleRefresh();
        onSelectionAction?.(action);
        return;
      }

      if (action === "new_folder") {
        openNewFolderDialog();
        onSelectionAction?.(action);
        return;
      }

      if (!targetEntry) {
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
          openDeleteDialog(targetEntry);
          break;
        case "rename":
          openRenameDialog(targetEntry);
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
      onFileDownload,
      onFileOpen,
      onNewFile,
      onSelectionAction,
      openDeleteDialog,
      openNewFolderDialog,
      openRenameDialog,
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
      if (dialogState) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeDialog();
        }
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "n" &&
        (onCreateFolder || onNewFolder)
      ) {
        e.preventDefault();
        openNewFolderDialog();
        return;
      }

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

      if (
        e.key === "F2" &&
        selectedEntry &&
        (onRenameEntry || onFileRename)
      ) {
        e.preventDefault();
        openRenameDialog(selectedEntry);
        return;
      }

      if (
        e.key === "Delete" &&
        selectedEntry &&
        (onDeleteEntry || onFileDelete)
      ) {
        e.preventDefault();
        openDeleteDialog(selectedEntry);
        return;
      }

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
      closeDialog,
      dialogState,
      entries,
      handleGoUp,
      handleRefresh,
      handleSelect,
      isControlledSelection,
      multiSelect,
      onCreateFolder,
      onDeleteEntry,
      onFileDelete,
      onFileRename,
      onKeyDown,
      onNewFolder,
      onRenameEntry,
      openDeleteDialog,
      openNewFolderDialog,
      openRenameDialog,
      selectedEntry,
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
      onNewFolder:
        onCreateFolder || onNewFolder ? openNewFolderDialog : undefined,
      canCreateFolder: !isReadOnlyDirectory && !isLoading,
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
      isReadOnlyDirectory,
      onCreateFolder,
      onNewFolder,
      openNewFolderDialog,
      searchQuery,
      showFoldersOnlyToggle,
    ],
  );

  const disabledContextActions = useMemo<SshFileAction[]>(
    () => (isReadOnlyDirectory ? ["new_folder", "rename", "delete"] : []),
    [isReadOnlyDirectory],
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
      disabledActions: disabledContextActions,
      getIcon,
      getExtraInfo,
      emptyMessage,
    }),
    [
      contextMenuActions,
      currentPath,
      disabledContextActions,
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
      wslRootPath: wslTreeRootPath,
      wslNodes: controlledWslTreeNodes,
      quickAccess,
      selectedPath: selectedTreePath ?? currentPath,
      openPath: openTreePath ?? currentPath,
      onNavigate: (path) => handleNavigate(path),
      onToggleExpand: onToggleTreeExpand,
      onAction: handleAction,
    }),
    [
      controlledTreeNodes,
      controlledWslTreeNodes,
      currentPath,
      handleAction,
      handleNavigate,
      onToggleTreeExpand,
      openTreePath,
      quickAccess,
      selectedTreePath,
      treeRootPath,
      wslTreeRootPath,
    ],
  );

  return (
    <div
      onKeyDown={handleContainerKeyDown}
      className={`ssh-browser-theme relative flex h-full flex-col overflow-hidden border border-line bg-canvas ${className}`}
      style={{ height }}
      role="application"
      aria-label={isEn ? "SSH file browser" : "Navegador de arquivos SSH"}
    >
      {dialogState && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 p-4 light:bg-zinc-900/30"
          role="dialog"
          aria-modal="true"
          onClick={closeDialog}
        >
          <form
            onSubmit={(e) => void submitDialog(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm border border-line-strong bg-surface p-4 text-primary shadow-2xl light:shadow-xl"
          >
            <div className="flex items-center gap-2">
              {dialogState.mode === "new_folder" && (
                <>
                  <FolderPlus className="h-4 w-4 shrink-0 text-brand" />
                  <h3 className="text-xs font-bold uppercase tracking-wider">
                    {isEn ? "New folder" : "Nova pasta"}
                  </h3>
                </>
              )}
              {dialogState.mode === "rename" && (
                <>
                  <Pencil className="h-4 w-4 shrink-0 text-brand" />
                  <h3 className="text-xs font-bold uppercase tracking-wider">
                    {isEn ? "Rename" : "Renomear"}
                  </h3>
                </>
              )}
              {dialogState.mode === "delete" && (
                <>
                  <Trash2 className="h-4 w-4 shrink-0 text-danger" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-danger">
                    {isEn ? "Delete item" : "Excluir item"}
                  </h3>
                </>
              )}
            </div>

            {dialogState.mode === "delete" ? (
              <div className="mt-3 space-y-2 text-xs text-muted">
                <p>
                  {dialogState.entry.is_dir
                    ? isEn
                      ? `Delete empty folder "${dialogState.entry.name}"?`
                      : `Deseja excluir a pasta vazia "${dialogState.entry.name}"?`
                    : isEn
                      ? `Permanently delete "${dialogState.entry.name}"?`
                      : `Deseja excluir permanentemente "${dialogState.entry.name}"?`}
                </p>
                {isNexusVaultFile(dialogState.entry) && (
                  <p className="border border-red-500/40 bg-red-500/10 p-2 font-bold text-danger light:border-red-200 light:bg-red-50">
                    {isEn
                      ? "Warning: this file is a Nexus vault."
                      : "Atenção: este arquivo é um cofre do Nexus."}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-3 space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-muted">
                  {dialogState.mode === "new_folder"
                    ? isEn
                      ? "Folder name"
                      : "Nome da pasta"
                    : isEn
                      ? "New name"
                      : "Novo nome"}
                </label>
                <input
                  ref={dialogInputRef}
                  type="text"
                  value={dialogInput}
                  onChange={(e) => setDialogInput(e.target.value)}
                  disabled={dialogSubmitting}
                  placeholder={
                    dialogState.mode === "new_folder"
                      ? isEn
                        ? "Example: .nexus"
                        : "Exemplo: .nexus"
                      : ""
                  }
                  className="w-full border border-line-strong bg-surface-low px-3 py-2 text-xs text-primary outline-none placeholder:text-faint focus:border-line-focus"
                />
              </div>
            )}

            {dialogError && (
              <div className="mt-3 flex items-start gap-1.5 border border-red-500/40 bg-red-500/10 p-2 text-xs text-danger light:border-red-200 light:bg-red-50">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{dialogError}</span>
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeDialog}
                disabled={dialogSubmitting}
                className="cursor-pointer border border-line-strong bg-surface-low px-3 py-1.5 text-xs font-bold text-secondary transition-colors hover:bg-surface-raised hover:text-primary disabled:opacity-50"
              >
                {isEn ? "Cancel" : "Cancelar"}
              </button>
              <button
                type="submit"
                disabled={dialogSubmitting}
                className={`flex cursor-pointer items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white transition-colors disabled:opacity-50 ${
                  dialogState.mode === "delete"
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-brand hover:bg-blue-700"
                }`}
              >
                {dialogSubmitting && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                {dialogState.mode === "new_folder"
                  ? isEn
                    ? "Create"
                    : "Criar"
                  : dialogState.mode === "rename"
                    ? isEn
                      ? "Save"
                      : "Salvar"
                    : isEn
                      ? "Delete"
                      : "Excluir"}
              </button>
            </div>
          </form>
        </div>
      )}

      {showToolbar && <SshFileToolbar {...toolbarProps} />}

      {error && (
        <div className="flex items-center justify-between gap-2 border-b border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs text-danger light:border-red-200 light:bg-red-50">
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
        <div className="flex items-center gap-2 border-b border-green-500/30 bg-green-500/10 px-3 py-1.5 text-xs text-success light:border-green-200 light:bg-green-50">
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