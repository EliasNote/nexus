import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  Download,
  Edit,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { SshEntry, SshFileAction } from "@/hooks/providers/ssh/sshFsTypes";
import { useTranslation } from "react-i18next";

export interface SshContextMenuProps {
  entry: SshEntry | null;
  currentPath: string;
  onAction: (action: SshFileAction, entry?: SshEntry) => void;
  disabledActions?: SshFileAction[];
  visibleActions?: SshFileAction[];
  showShortcuts?: boolean;
  triggerClassName?: string;
  children: React.ReactNode;
}

const MENU_GROUPS: SshFileAction[][] = [
  ["open", "download"],
  ["rename", "copy_path"],
  ["new_folder", "new_file"],
  ["delete"],
  ["refresh"],
];

export function SshContextMenu({
  entry,
  currentPath,
  onAction,
  disabledActions = [],
  visibleActions,
  showShortcuts = true,
  triggerClassName = "",
  children,
}: SshContextMenuProps) {
  const { i18n } = useTranslation();
  const isEn = i18n.resolvedLanguage?.startsWith("en") ?? false;

  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  const actionConfig = useMemo<
    Record<
      SshFileAction,
      {
        label: string;
        icon: React.ReactNode;
        shortcut?: string;
        danger?: boolean;
        disabledWhen: (target: SshEntry | null) => boolean;
      }
    >
  >(
    () => ({
      open: {
        label: entry?.is_dir
          ? isEn
            ? "Open folder"
            : "Abrir pasta"
          : isEn
            ? "Open"
            : "Abrir",
        icon: entry?.is_dir ? (
          <Folder className="h-4 w-4 shrink-0" />
        ) : (
          <FileText className="h-4 w-4 shrink-0" />
        ),
        shortcut: "Enter",
        disabledWhen: (target) => !target,
      },
      download: {
        label: isEn ? "Download" : "Baixar",
        icon: <Download className="h-4 w-4 shrink-0" />,
        shortcut: "Ctrl+S",
        disabledWhen: (target) => !target || target.is_dir,
      },
      delete: {
        label: isEn ? "Delete" : "Excluir",
        icon: <Trash2 className="h-4 w-4 shrink-0" />,
        shortcut: "Del",
        danger: true,
        disabledWhen: (target) => !target,
      },
      rename: {
        label: isEn ? "Rename" : "Renomear",
        icon: <Edit className="h-4 w-4 shrink-0" />,
        shortcut: "F2",
        disabledWhen: (target) => !target,
      },
      new_folder: {
        label: isEn ? "New folder" : "Nova pasta",
        icon: <FolderPlus className="h-4 w-4 shrink-0" />,
        disabledWhen: () => false,
      },
      new_file: {
        label: isEn ? "New file" : "Novo arquivo",
        icon: <FilePlus className="h-4 w-4 shrink-0" />,
        disabledWhen: (target) => Boolean(target && !target.is_dir),
      },
      copy_path: {
        label: isEn ? "Copy path" : "Copiar caminho",
        icon: <Copy className="h-4 w-4 shrink-0" />,
        shortcut: "Ctrl+C",
        disabledWhen: (target) => !target,
      },
      refresh: {
        label: isEn ? "Refresh" : "Atualizar",
        icon: <RefreshCw className="h-4 w-4 shrink-0" />,
        shortcut: "F5",
        disabledWhen: () => false,
      },
    }),
    [entry?.is_dir, isEn],
  );

  const openMenu = useCallback((clientX: number, clientY: number) => {
    const menuWidth = 224;
    const menuHeight = 200;
    const clampedX = Math.min(clientX, window.innerWidth - menuWidth - 8);
    const clampedY = Math.min(clientY, window.innerHeight - menuHeight - 8);
    setPosition({ x: Math.max(8, clampedX), y: Math.max(8, clampedY) });
    setIsOpen(true);
  }, []);

  const closeMenu = useCallback(() => {
    setIsOpen(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, closeMenu]);

  const handleAction = (action: SshFileAction) => {
    const config = actionConfig[action];
    const isDisabled =
      disabledActions.includes(action) || config.disabledWhen(entry);

    if (!isDisabled) {
      onAction(action, entry ?? undefined);
    }
    closeMenu();
  };

  const filteredGroups = useMemo(() => {
    if (!visibleActions) return MENU_GROUPS;
    const allowed = new Set(visibleActions);
    return MENU_GROUPS.map((group) =>
      group.filter((action) => allowed.has(action)),
    ).filter((group) => group.length > 0);
  }, [visibleActions]);

  return (
    <>
      <div
        className={triggerClassName}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openMenu(e.clientX, e.clientY);
        }}
      >
        {children}
      </div>

      {isOpen && (
        <div
          ref={menuRef}
          className="fixed z-[100] w-56 border border-line-strong bg-surface py-1 text-primary shadow-2xl light:shadow-lg"
          style={{ left: position.x, top: position.y }}
          role="menu"
          aria-orientation="vertical"
          onClick={(e) => e.stopPropagation()}
        >
          {filteredGroups.map((group, groupIndex) => (
            <React.Fragment key={groupIndex}>
              {group.map((action) => {
                const config = actionConfig[action];
                const isDisabled =
                  disabledActions.includes(action) ||
                  config.disabledWhen(entry);

                return (
                  <button
                    key={action}
                    type="button"
                    onClick={() => handleAction(action)}
                    disabled={isDisabled}
                    className={`flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors ${
                      isDisabled
                        ? "cursor-not-allowed opacity-40"
                        : config.danger
                          ? "text-danger hover:bg-red-alert hover:text-white light:hover:bg-red-50 light:hover:text-red-700"
                          : "text-secondary hover:bg-surface-raised hover:text-primary"
                    }`}
                    role="menuitem"
                  >
                    {config.icon}
                    <span className="truncate">{config.label}</span>
                    {showShortcuts && config.shortcut && (
                      <span className="ml-auto text-[11px] text-faint">
                        {config.shortcut}
                      </span>
                    )}
                  </button>
                );
              })}
              {groupIndex < filteredGroups.length - 1 && (
                <div className="my-1 h-px bg-line" role="separator" />
              )}
            </React.Fragment>
          ))}

          {!entry && (
            <>
              <div className="my-1 h-px bg-line" role="separator" />
              <div
                className="truncate px-3 py-1 text-[11px] text-faint"
                title={currentPath}
              >
                {currentPath}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}