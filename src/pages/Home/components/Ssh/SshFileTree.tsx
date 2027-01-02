import { useCallback, useEffect, useState } from "react";
import {
  ChevronRight,
  Folder,
  FolderOpen,
  HardDrive,
  Home,
  Loader2,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { SshContextMenu } from "./SshContextMenu";
import type { SshEntry, SshFileAction } from "@/hooks/providers/ssh/sshFsTypes";
import { useTranslation } from "react-i18next";

export interface QuickAccessItem {
  label: string;
  path: string;
  icon?: "home" | "root" | "vault" | "wsl";
}

export interface TreeNode {
  entry: SshEntry;
  path: string;
  children?: TreeNode[];
  loading?: boolean;
  expanded?: boolean;
  hasChildren?: boolean;
}

export interface SshFileTreeProps {
  rootPath: string;
  nodes: TreeNode[];
  wslRootPath?: string;
  wslNodes?: TreeNode[];
  quickAccess?: QuickAccessItem[];
  selectedPath?: string;
  openPath?: string;
  onNavigate: (path: string) => void;
  onToggleExpand?: (path: string, node: TreeNode) => void;
  onAction?: (action: SshFileAction, entry?: SshEntry) => void;
  className?: string;
  indentSize?: number;
  maxDepth?: number;
}

function TreeNodeComponent({
  node,
  depth = 0,
  selectedPath,
  openPath,
  onNavigate,
  onToggleExpand,
  onAction,
  indentSize = 14,
  maxDepth = 0,
}: {
  node: TreeNode;
  depth: number;
  selectedPath?: string;
  openPath?: string;
  onNavigate: (path: string) => void;
  onToggleExpand?: (path: string, node: TreeNode) => void;
  onAction?: (action: SshFileAction, entry?: SshEntry) => void;
  indentSize: number;
  maxDepth: number;
}) {
  const { i18n } = useTranslation();
  const isEn = i18n.resolvedLanguage?.startsWith("en") ?? false;

  const [internalExpanded, setInternalExpanded] = useState(
    node.expanded ?? false,
  );

  useEffect(() => {
    if (node.expanded !== undefined) {
      setInternalExpanded(node.expanded);
    }
  }, [node.expanded]);

  const isExpanded = node.expanded ?? internalExpanded;
  const isLoading = node.loading ?? false;
  const children = node.children ?? [];
  const hasKnownChildren = children.length > 0;
  const canAttemptExpand =
    node.entry.is_dir &&
    (maxDepth === 0 || depth < maxDepth) &&
    node.hasChildren !== false;

  const isSelected = selectedPath === node.path;
  const isOpen = openPath === node.path;
  const indent = depth * indentSize;

  const handleToggle = useCallback(() => {
    if (!canAttemptExpand) return;
    const nextExpanded = !isExpanded;
    setInternalExpanded(nextExpanded);
    onToggleExpand?.(node.path, { ...node, expanded: nextExpanded });
  }, [canAttemptExpand, isExpanded, node, onToggleExpand]);

  return (
    <div className="select-none">
      <SshContextMenu
        entry={node.entry}
        currentPath={node.path}
        onAction={(action) => onAction?.(action, node.entry)}
        visibleActions={onAction ? ["open", "copy_path", "refresh"] : []}
        triggerClassName="w-full"
      >
        <div
          onClick={(e) => {
            e.stopPropagation();
            if (node.entry.is_dir) onNavigate(node.path);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (node.entry.is_dir) onNavigate(node.path);
            } else if (e.key === "ArrowRight" && canAttemptExpand && !isExpanded) {
              e.preventDefault();
              handleToggle();
            } else if (e.key === "ArrowLeft" && isExpanded) {
              e.preventDefault();
              handleToggle();
            }
          }}
          tabIndex={0}
          role="treeitem"
          aria-selected={isSelected}
          aria-expanded={canAttemptExpand ? isExpanded : undefined}
          aria-busy={isLoading}
          aria-level={depth + 1}
          className={`flex cursor-pointer items-center gap-1 border-l-2 py-1.5 pr-2 text-xs transition-colors ${
            isSelected
              ? "border-l-brand bg-selected font-bold text-primary"
              : isOpen
                ? "border-l-transparent bg-surface-raised text-primary"
                : "border-l-transparent text-secondary hover:bg-surface-hover hover:text-primary"
          }`}
          style={{ paddingLeft: `${indent + 6}px` }}
        >
          {canAttemptExpand ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleToggle();
              }}
              className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center text-muted hover:text-primary"
              aria-label={
                isExpanded
                  ? isEn
                    ? "Collapse"
                    : "Recolher"
                  : isEn
                    ? "Expand"
                    : "Expandir"
              }
            >
              <ChevronRight
                className={`h-3 w-3 transition-transform ${
                  isExpanded ? "rotate-90" : ""
                }`}
              />
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}

          <span className="shrink-0">
            {isExpanded ? (
              <FolderOpen className="h-3.5 w-3.5 text-amber-400 light:text-amber-600" />
            ) : (
              <Folder className="h-3.5 w-3.5 text-amber-400 light:text-amber-600" />
            )}
          </span>

          <span className="flex-1 truncate" title={node.entry.name}>
            {node.entry.name}
          </span>

          {isLoading && (
            <Loader2 className="ml-auto h-3 w-3 shrink-0 animate-spin text-muted" />
          )}
        </div>

        {isExpanded && hasKnownChildren && (
          <div>
            {children.map((child) => (
              <TreeNodeComponent
                key={child.path}
                node={child}
                depth={depth + 1}
                selectedPath={selectedPath}
                openPath={openPath}
                onNavigate={onNavigate}
                onToggleExpand={onToggleExpand}
                onAction={onAction}
                indentSize={indentSize}
                maxDepth={maxDepth}
              />
            ))}
          </div>
        )}
      </SshContextMenu>
    </div>
  );
}

export function SshFileTree({
  rootPath,
  nodes,
  wslRootPath,
  wslNodes,
  quickAccess = [],
  selectedPath,
  openPath,
  onNavigate,
  onToggleExpand,
  onAction,
  className = "",
  indentSize = 14,
  maxDepth = 0,
}: SshFileTreeProps) {
  const { i18n } = useTranslation();
  const isEn = i18n.resolvedLanguage?.startsWith("en") ?? false;

  const renderQuickIcon = (icon?: QuickAccessItem["icon"]) => {
    switch (icon) {
      case "home":
        return <Home className="h-3.5 w-3.5 shrink-0 text-brand" />;
      case "vault":
        return <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-success" />;
      case "wsl":
        return <Terminal className="h-3.5 w-3.5 shrink-0 text-brand" />;
      default:
        return <HardDrive className="h-3.5 w-3.5 shrink-0 text-muted" />;
    }
  };

  return (
    <aside
      className={`flex h-full flex-col overflow-hidden bg-surface-low ${className}`}
      role="tree"
      aria-label={isEn ? "Folder navigation" : "Navegação de pastas"}
    >
      <div className="flex-1 overflow-y-auto py-2">
        {quickAccess.length > 0 && (
          <div className="mb-3">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-faint">
              {isEn ? "Quick access" : "Acesso rápido"}
            </p>
            {quickAccess.map((item) => {
              const active = selectedPath === item.path;
              return (
                <button
                  key={`${item.label}:${item.path}`}
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  title={item.path}
                  className={`flex w-full cursor-pointer items-center gap-2 border-l-2 px-3 py-1.5 text-left text-xs transition-colors ${
                    active
                      ? "border-l-brand bg-selected font-bold text-primary"
                      : "border-l-transparent text-secondary hover:bg-surface-hover hover:text-primary"
                  }`}
                >
                  {renderQuickIcon(item.icon)}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <div>
          <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-faint">
            {isEn ? "Directories" : "Diretórios"}
          </p>

          <button
            type="button"
            onClick={() => onNavigate(rootPath)}
            className={`flex w-full cursor-pointer items-center gap-2 border-l-2 px-3 py-1.5 text-left text-xs transition-colors ${
              selectedPath === rootPath
                ? "border-l-brand bg-selected font-bold text-primary"
                : "border-l-transparent text-secondary hover:bg-surface-hover hover:text-primary"
            }`}
            title={rootPath}
          >
            <HardDrive className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span className="truncate">{rootPath}</span>
          </button>

          {nodes.map((node) => (
            <TreeNodeComponent
              key={node.path}
              node={node}
              depth={1}
              selectedPath={selectedPath}
              openPath={openPath}
              onNavigate={onNavigate}
              onToggleExpand={onToggleExpand}
              onAction={onAction}
              indentSize={indentSize}
              maxDepth={maxDepth}
            />
          ))}

          {wslRootPath && (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => onNavigate(wslRootPath)}
                className={`flex w-full cursor-pointer items-center gap-2 border-l-2 px-3 py-1.5 text-left text-xs transition-colors ${
                  selectedPath === wslRootPath
                    ? "border-l-brand bg-selected font-bold text-primary"
                    : "border-l-transparent text-secondary hover:bg-surface-hover hover:text-primary"
                }`}
                title={wslRootPath}
              >
                <Terminal className="h-3.5 w-3.5 shrink-0 text-brand" />
                <span className="truncate">Linux (WSL)</span>
              </button>

              {(wslNodes ?? []).map((node) => (
                <TreeNodeComponent
                  key={node.path}
                  node={node}
                  depth={1}
                  selectedPath={selectedPath}
                  openPath={openPath}
                  onNavigate={onNavigate}
                  onToggleExpand={onToggleExpand}
                  onAction={onAction}
                  indentSize={indentSize}
                  maxDepth={maxDepth}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

export function entriesToTreeNodes(
  entries: SshEntry[],
  basePath: string,
  options?: {
    markHasChildren?: (entry: SshEntry) => boolean;
  },
): TreeNode[] {
  const normalizedBase =
    basePath === "/" ? "" : basePath.replace(/\/+$/, "");

  return entries
    .filter((e) => e.is_dir)
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    )
    .map((entry) => ({
      entry,
      path: `${normalizedBase}/${entry.name}` || "/",
      hasChildren: options?.markHasChildren?.(entry) ?? true,
      expanded: false,
      loading: false,
    }));
}