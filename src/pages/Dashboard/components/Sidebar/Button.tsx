import { useEffect, useRef, useState } from "react";
import { EllipsisVertical, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

export const Button = ({
  id,
  selectedId,
  title,
  setSelected,
  icon,
  onClick,
  isSyncButton,
  isSyncButtonAllowed,
  isDirectory,
  onRenameDirectory,
  onDeleteDirectory,
}: {
  id: number | string;
  selectedId: number | string;
  title: string;
  setSelected: (id: number | string) => void;
  icon: React.ReactNode;
  onClick?: () => void;
  isSyncButton?: boolean;
  isSyncButtonAllowed?: boolean;
  isDirectory?: boolean;
  onRenameDirectory?: (name: string) => void | Promise<void>;
  onDeleteDirectory?: () => void;
}) => {
  const { t } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [titleText, setTitleText] = useState(title);
  const [isRenameDirectory, setIsRenameDirectory] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isSelected = id === selectedId && !isSyncButton;
  const iconStyle = `font-medium ${isSelected ? "text-navigation-accent" : isSyncButtonAllowed ? "text-muted group-hover:text-navigation-accent" : "text-muted group-hover:text-muted"}`;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (isRenameDirectory) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isRenameDirectory]);

  const handleSelect = () => {
    if (isRenameDirectory) return;
    if (!isSyncButton) setSelected(id);

    onClick?.();
  };

  const cancelRename = () => {
    setTitleText(title);
    setIsRenameDirectory(false);
  };

  const confirmRename = async () => {
    const trimmedTitle = titleText.trim();

    if (!trimmedTitle) {
      cancelRename();
      return;
    }

    if (trimmedTitle !== title) {
      await onRenameDirectory?.(trimmedTitle);
    }

    setTitleText(trimmedTitle);
    setIsRenameDirectory(false);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      className={`group relative flex items-center justify-between px-3 py-[8px] w-[248px] h-fit text-[14px] ${isSyncButton && !isSyncButtonAllowed ? "cursor-default" : "cursor-pointer"} border-l-3 ${isSelected ? "border-l-navigation-accent bg-selected" : isSyncButtonAllowed ? "border-l-transparent hover:border-l-navigation-accent" : "border-l-transparent hover:border-l-line-strong hover:bg-surface"}`}
      onClick={handleSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          handleSelect();
        }
      }}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <span className={iconStyle}>{icon}</span>
        {isDirectory && isRenameDirectory ? (
          <input
            ref={inputRef}
            type="text"
            value={titleText}
            className="min-w-0 flex-1 bg-surface border border-line-strong px-1 py-0.5 font-medium text-primary outline-none focus:border-navigation-accent"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => setTitleText(event.target.value)}
            onBlur={confirmRename}
            onKeyDown={(event) => {
              event.stopPropagation();

              if (event.key === "Enter") {
                event.preventDefault();
                confirmRename();
              }

              if (event.key === "Escape") {
                event.preventDefault();
                cancelRename();
              }
            }}
          />
        ) : (
          <span
            className={`font-medium truncate ${isSelected ? "text-primary" : isSyncButtonAllowed ? "text-secondary group-hover:text-navigation-accent" : "text-secondary group-hover:text-primary"}`}
          >
            {isDirectory && `/`}
            {title}
          </span>
        )}
      </div>

      {isDirectory && !isRenameDirectory && (
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            aria-label={t("dashboard.directoryOptions", { name: title })}
            className={`flex items-center justify-center opacity-0 group-hover:opacity-100 text-muted hover:text-secondary transition-opacity cursor-pointer ${isMenuOpen ? "opacity-100 text-secondary" : ""}`}
            onClick={(event) => {
              event.stopPropagation();
              setIsMenuOpen((prev) => !prev);
            }}
          >
            <EllipsisVertical strokeWidth={2.5} size={18} />
          </button>

          {isMenuOpen && (
            <div
              className="nexus-sidebar-menu absolute right-0 top-6 z-50 w-36 border border-line-strong bg-surface shadow-xl"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-secondary hover:bg-surface-raised hover:text-primary cursor-pointer"
                onClick={() => {
                  setTitleText(title);
                  setIsMenuOpen(false);
                  setIsRenameDirectory(true);
                }}
              >
                <Pencil size={14} />
                {t("dashboard.rename")}
              </button>

              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-red-alert hover:bg-red-alert hover:text-white cursor-pointer"
                onClick={() => {
                  setIsMenuOpen(false);
                  onDeleteDirectory?.();
                }}
              >
                <Trash2 size={14} />
                {t("dashboard.delete")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
