import { useCallback, useMemo, useRef, type KeyboardEvent } from "react";
import {
  Archive,
  Check,
  Code,
  FileText,
  Folder,
  Image,
  Lock,
  Music,
  ShieldCheck,
  Video,
} from "lucide-react";
import { SshContextMenu } from "./SshContextMenu";
import type { SshEntry, SshFileAction } from "@/hooks/providers/ssh/sshFsTypes";
import { useTranslation } from "react-i18next";
import { SSH_VAULT_FILENAME } from "@/hooks/providers/ssh/sshSync";

export interface SshFileGridProps {
  entries: SshEntry[];
  currentPath: string;
  selectedEntry: SshEntry | null;
  selectedEntries: SshEntry[];
  viewMode: "grid" | "list";
  onSelect: (entry: SshEntry | null, multi?: boolean) => void;
  onDoubleClick: (entry: SshEntry) => void;
  onAction: (action: SshFileAction, entry?: SshEntry) => void;
  onContextMenu?: (entry: SshEntry | null, event: React.MouseEvent) => void;
  isLoading?: boolean;
  operationLoading?: Record<string, boolean>;
  filesOnly?: boolean;
  foldersOnly?: boolean;
  multiSelect?: boolean;
  contextMenuActions?: SshFileAction[];
  disabledActions?: SshFileAction[];
  className?: string;
  getIcon?: (entry: SshEntry) => React.ReactNode;
  getExtraInfo?: (entry: SshEntry) => { label: string; value: string }[];
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  emptyMessage?: string;
}

/** Tons de ícone: -400 no escuro, -600 no claro para manter contraste sobre fundo branco. */
const ICON_TONE = {
  amber: "text-amber-400 light:text-amber-600",
  emerald: "text-emerald-400 light:text-emerald-600",
  orange: "text-orange-400 light:text-orange-600",
  purple: "text-purple-400 light:text-purple-600",
  yellow: "text-yellow-400 light:text-yellow-600",
  blue: "text-blue-400 light:text-blue-600",
  red: "text-red-400 light:text-red-600",
  pink: "text-pink-400 light:text-pink-600",
  green: "text-green-400 light:text-green-600",
} as const;

const VAULT_BADGE_CLASS =
  "border border-green-500/40 bg-green-500/15 px-1.5 py-0.5 text-[10px] font-bold text-success light:border-green-300 light:bg-green-50";

const DEFAULT_FILE_ICONS: Record<string, React.ReactNode> = {
  png: <Image className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  jpg: <Image className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  jpeg: <Image className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  gif: <Image className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  webp: <Image className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  svg: <Image className={`h-4 w-4 ${ICON_TONE.orange}`} />,
  mp4: <Video className={`h-4 w-4 ${ICON_TONE.purple}`} />,
  webm: <Video className={`h-4 w-4 ${ICON_TONE.purple}`} />,
  mov: <Video className={`h-4 w-4 ${ICON_TONE.purple}`} />,
  mkv: <Video className={`h-4 w-4 ${ICON_TONE.purple}`} />,
  mp3: <Music className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  wav: <Music className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  ogg: <Music className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  flac: <Music className={`h-4 w-4 ${ICON_TONE.emerald}`} />,
  js: <Code className={`h-4 w-4 ${ICON_TONE.yellow}`} />,
  ts: <Code className={`h-4 w-4 ${ICON_TONE.blue}`} />,
  jsx: <Code className={`h-4 w-4 ${ICON_TONE.yellow}`} />,
  tsx: <Code className={`h-4 w-4 ${ICON_TONE.blue}`} />,
  json: <Code className="h-4 w-4 text-brand" />,
  html: <Code className={`h-4 w-4 ${ICON_TONE.red}`} />,
  css: <Code className={`h-4 w-4 ${ICON_TONE.pink}`} />,
  py: <Code className={`h-4 w-4 ${ICON_TONE.green}`} />,
  rs: <Code className={`h-4 w-4 ${ICON_TONE.orange}`} />,
  sh: <Code className={`h-4 w-4 ${ICON_TONE.green}`} />,
  md: <FileText className="h-4 w-4 text-muted" />,
  txt: <FileText className="h-4 w-4 text-muted" />,
  zip: <Archive className={`h-4 w-4 ${ICON_TONE.red}`} />,
  tar: <Archive className={`h-4 w-4 ${ICON_TONE.red}`} />,
  gz: <Archive className={`h-4 w-4 ${ICON_TONE.red}`} />,
  rar: <Archive className={`h-4 w-4 ${ICON_TONE.red}`} />,
  "7z": <Archive className={`h-4 w-4 ${ICON_TONE.red}`} />,
  pem: <Lock className={`h-4 w-4 ${ICON_TONE.amber}`} />,
  key: <Lock className={`h-4 w-4 ${ICON_TONE.amber}`} />,
  crt: <Lock className={`h-4 w-4 ${ICON_TONE.amber}`} />,
  pub: <Lock className={`h-4 w-4 ${ICON_TONE.amber}`} />,
};

export function isNexusVaultFile(entry: SshEntry): boolean {
  return (
    !entry.is_dir && entry.name === SSH_VAULT_FILENAME
  );
}

function getDefaultIcon(entry: SshEntry, large = false): React.ReactNode {
  const sizeClass = large ? "h-8 w-8" : "h-4 w-4";

  if (entry.is_dir) {
    return <Folder className={`${sizeClass} ${ICON_TONE.amber}`} />;
  }
  if (isNexusVaultFile(entry)) {
    return <ShieldCheck className={`${sizeClass} text-success`} />;
  }
  const ext = entry.name.split(".").pop()?.toLowerCase();
  if (!large && ext && DEFAULT_FILE_ICONS[ext]) {
    return DEFAULT_FILE_ICONS[ext];
  }
  return <FileText className={`${sizeClass} text-muted`} />;
}

function getEntryTypeLabel(entry: SshEntry, isEn: boolean): string {
  if (isNexusVaultFile(entry)) {
    return isEn ? "Nexus Vault" : "Cofre Nexus";
  }
  if (entry.is_dir) {
    return isEn ? "Folder" : "Pasta";
  }
  const ext = entry.name.split(".").pop()?.toUpperCase();
  if (ext && ext !== entry.name.toUpperCase()) {
    return isEn ? `${ext} file` : `Arquivo ${ext}`;
  }
  return isEn ? "File" : "Arquivo";
}

export function SshFileGrid({
  entries,
  currentPath,
  selectedEntry,
  selectedEntries,
  viewMode,
  onSelect,
  onDoubleClick,
  onAction,
  onContextMenu,
  isLoading = false,
  operationLoading = {},
  filesOnly = false,
  foldersOnly = false,
  multiSelect = false,
  contextMenuActions,
  disabledActions = [],
  className = "",
  getIcon,
  getExtraInfo = () => [],
  onKeyDown,
  emptyMessage,
}: SshFileGridProps) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.resolvedLanguage?.startsWith("en") ?? false;
  const gridRef = useRef<HTMLDivElement>(null);

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (filesOnly && entry.is_dir) return false;
      if (foldersOnly && !entry.is_dir) return false;
      return true;
    });
  }, [entries, filesOnly, foldersOnly]);

  const sortedEntries = useMemo(() => {
    return [...filteredEntries].sort((a, b) => {
      if (a.is_dir && !b.is_dir) return -1;
      if (!a.is_dir && b.is_dir) return 1;
      if (isNexusVaultFile(a) && !isNexusVaultFile(b)) return -1;
      if (!isNexusVaultFile(a) && isNexusVaultFile(b)) return 1;
      return a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    });
  }, [filteredEntries]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === "INPUT" || targetTag === "TEXTAREA") return;

      if (
        sortedEntries.length > 0 &&
        (e.key === "ArrowDown" ||
          e.key === "ArrowRight" ||
          e.key === "ArrowUp" ||
          e.key === "ArrowLeft")
      ) {
        e.preventDefault();
        const currentIdx = selectedEntry
          ? sortedEntries.findIndex((item) => item.name === selectedEntry.name)
          : -1;
        const delta = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
        const nextIdx =
          currentIdx === -1
            ? 0
            : Math.max(
                0,
                Math.min(sortedEntries.length - 1, currentIdx + delta),
              );
        onSelect(sortedEntries[nextIdx], false);
        return;
      }

      if (e.key === "Enter" && selectedEntry) {
        e.preventDefault();
        onDoubleClick(selectedEntry);
        return;
      }

      onKeyDown?.(e);
    },
    [onDoubleClick, onKeyDown, onSelect, selectedEntry, sortedEntries],
  );

  const backgroundMenuActions = useMemo<SshFileAction[]>(() => {
    const canShowNewFolder =
      !contextMenuActions || contextMenuActions.includes("new_folder");
    return canShowNewFolder ? ["new_folder", "refresh"] : ["refresh"];
  }, [contextMenuActions]);

  if (isLoading && sortedEntries.length === 0) {
    return (
      <div
        ref={gridRef}
        className={`h-full w-full overflow-auto bg-canvas p-3 ${
          viewMode === "grid"
            ? "grid auto-rows-max grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4"
            : "space-y-1"
        } ${className}`}
        role="list"
        aria-label={isEn ? "Loading files" : "Carregando arquivos"}
      >
        {Array.from({ length: viewMode === "grid" ? 12 : 8 }).map((_, i) => (
          <div
            key={i}
            className={`animate-pulse border border-line bg-surface ${
              viewMode === "grid"
                ? "flex h-24 flex-col items-center justify-center gap-2 p-3"
                : "flex h-9 items-center gap-3 px-3"
            }`}
          >
            <div className="h-4 w-4 bg-surface-raised" />
            <div className="h-3 w-32 bg-surface-raised" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <SshContextMenu
      entry={null}
      currentPath={currentPath}
      onAction={onAction}
      visibleActions={backgroundMenuActions}
      disabledActions={disabledActions}
      triggerClassName="h-full w-full"
    >
      <div
        ref={gridRef}
        onKeyDown={handleKeyDown}
        onClick={() => onSelect(null)}
        tabIndex={0}
        className={`flex h-full w-full flex-col overflow-auto bg-canvas focus:outline-none ${className}`}
        role="listbox"
        aria-label={isEn ? "Files and folders" : "Arquivos e pastas"}
        aria-multiselectable={multiSelect}
      >
        {viewMode === "list" && sortedEntries.length > 0 && (
          <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_130px] items-center border-b border-line bg-surface-low px-4 py-1.5 text-[11px] font-bold uppercase tracking-wider text-faint">
            <span>{isEn ? "Name" : "Nome"}</span>
            <span className="text-right">{isEn ? "Type" : "Tipo"}</span>
          </div>
        )}

        <div
          className={
            viewMode === "grid"
              ? "grid auto-rows-max grid-cols-2 gap-2 p-3 sm:grid-cols-3 md:grid-cols-4"
              : "flex flex-col"
          }
        >
          {sortedEntries.map((entry, index) => {
            const isSelected = selectedEntry?.name === entry.name;
            const isMultiSelected = selectedEntries.some(
              (e) => e.name === entry.name,
            );
            const highlighted = isSelected || isMultiSelected;
            const isOpLoading = [
              `delete:${entry.name}`,
              `rename:${entry.name}`,
              `mkdir:${entry.name}`,
              `mkfile:${entry.name}`,
            ].some((k) => operationLoading[k]);
            const vaultMatch = isNexusVaultFile(entry);
            const iconNode = getIcon
              ? getIcon(entry)
              : getDefaultIcon(entry, viewMode === "grid");

            return (
              <SshContextMenu
                key={entry.name}
                entry={entry}
                currentPath={currentPath}
                onAction={onAction}
                visibleActions={contextMenuActions}
                disabledActions={disabledActions}
                triggerClassName="w-full"
              >
                {viewMode === "list" ? (
                  <div
                    role="option"
                    aria-selected={highlighted}
                    data-index={index}
                    data-name={entry.name}
                    data-is-dir={entry.is_dir}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(entry, multiSelect && (e.ctrlKey || e.metaKey));
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onDoubleClick(entry);
                    }}
                    onContextMenu={(e) => {
                      onContextMenu?.(entry, e);
                      onSelect(entry, false);
                    }}
                    className={`grid cursor-pointer select-none grid-cols-[minmax(0,1fr)_130px] items-center border-b border-line px-4 py-2 text-xs transition-colors ${
                      highlighted
                        ? "border-l-2 border-l-brand bg-selected text-primary"
                        : "border-l-2 border-l-transparent bg-transparent text-secondary hover:bg-surface-hover hover:text-primary"
                    } ${isOpLoading ? "pointer-events-none opacity-50" : ""}`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5 pr-3">
                      <span className="shrink-0">{iconNode}</span>
                      <span
                        className={`truncate ${
                          highlighted || vaultMatch ? "font-bold text-primary" : ""
                        }`}
                        title={entry.name}
                      >
                        {entry.name}
                      </span>
                      {vaultMatch && (
                        <span className={`shrink-0 ${VAULT_BADGE_CLASS}`}>
                          NEXUS
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 text-[11px] text-faint">
                      {getExtraInfo(entry).map((info, infoIndex) => (
                        <span key={infoIndex} title={info.label}>
                          {info.value}
                        </span>
                      ))}
                      <span className={vaultMatch ? "font-bold text-success" : ""}>
                        {getEntryTypeLabel(entry, isEn)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div
                    role="option"
                    aria-selected={highlighted}
                    data-index={index}
                    data-name={entry.name}
                    data-is-dir={entry.is_dir}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(entry, multiSelect && (e.ctrlKey || e.metaKey));
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onDoubleClick(entry);
                    }}
                    onContextMenu={(e) => {
                      onContextMenu?.(entry, e);
                      onSelect(entry, false);
                    }}
                    className={`relative flex h-24 cursor-pointer select-none flex-col items-center justify-center gap-2 border p-3 text-center transition-colors ${
                      highlighted
                        ? "border-brand bg-selected text-primary"
                        : "border-line bg-surface text-secondary hover:border-line-strong hover:bg-surface-raised hover:text-primary"
                    } ${isOpLoading ? "pointer-events-none opacity-50" : ""}`}
                  >
                    <span className="shrink-0">{iconNode}</span>
                    <p
                      className="w-full truncate text-xs font-medium text-primary"
                      title={entry.name}
                    >
                      {entry.name}
                    </p>
                    {vaultMatch && (
                      <span className={VAULT_BADGE_CLASS}>
                        NEXUS
                      </span>
                    )}
                    {highlighted && (
                      <div className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center bg-brand">
                        <Check className="h-3 w-3 text-white" strokeWidth={3} />
                      </div>
                    )}
                  </div>
                )}
              </SshContextMenu>
            );
          })}
        </div>

        {sortedEntries.length === 0 && !isLoading && (
          <div className="flex flex-1 flex-col items-center justify-center py-12 text-center text-muted">
            <Folder className="mb-3 h-10 w-10 opacity-35" />
            <p className="text-sm font-medium">
              {emptyMessage ??
                (foldersOnly
                  ? isEn
                    ? "No folders found"
                    : "Nenhuma pasta encontrada"
                  : filesOnly
                    ? isEn
                      ? "No files found"
                      : "Nenhum arquivo encontrado"
                    : t("ssh.emptyFolder"))}
            </p>
          </div>
        )}
      </div>
    </SshContextMenu>
  );
}