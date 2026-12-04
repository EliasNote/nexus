import { useState, useRef, useEffect } from "react";
import { ChevronDown, Check, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Directory } from "@/utils/vault";
import { useTranslation } from "react-i18next";

export const DirectorySelect = ({
  iconTop: Icontop,
  topName,
  isEdit,
  directories,
  disabled,
  selectedDirectoriesIds,
  setSelectedDirectoriesIds,
  autoFocus,
  onDoubleClick,
}: {
  iconTop: LucideIcon;
  topName: string;
  isEdit?: boolean;
  directories: Directory[];
  disabled?: boolean;
  selectedDirectoriesIds: string[];
  setSelectedDirectoriesIds: (ids: string[]) => void;
  autoFocus?: boolean;
  onDoubleClick?: () => void;
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (autoFocus && !disabled) {
      dropdownRef.current?.focus();
    }
  }, [autoFocus, disabled]);

  const toggleDirectory = (id: string) => {
    const newIds = selectedDirectoriesIds.includes(id)
      ? selectedDirectoriesIds.filter((i) => i !== id)
      : [...selectedDirectoriesIds, id];

    setSelectedDirectoriesIds(newIds);
  };

  const safeDirectories = Array.isArray(directories) ? directories : [];

  const selectedDirectories = safeDirectories.filter((directory) =>
    selectedDirectoriesIds.includes(directory.id),
  );

  return (
    <div
      className="flex flex-col gap-0.5 w-full max-w-[760px] outline-none"
      ref={dropdownRef}
      onDoubleClick={() => {
        onDoubleClick?.()
        setIsOpen(true)
      }}
      tabIndex={-1}
    >
      <span className="text-[12px] text-muted font-medium flex items-start gap-1">
        <Icontop size={16} strokeWidth={1.5} />
        <span>{topName}</span>
      </span>

      <div className="relative">
        <button
          disabled={disabled}
          onClick={() => setIsOpen(!isOpen)}
          className={`flex items-center justify-between bg-surface border ${isOpen ? "border-line-focus" : "border-line"} h-[45px] w-full px-3 ${disabled ? "pointer-events-none" : "cursor-pointer"} transition-colors`}
        >
          <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">
            {selectedDirectories.length > 0 ? (
              selectedDirectories.map((directory) => (
                <span
                  key={directory.id}
                  className="flex items-center gap-1 bg-surface-raised text-primary text-[12px] px-2 py-0.5 whitespace-nowrap border border-line-strong"
                >
                  {directory.name}
                  <X
                    size={14}
                    className={`${isEdit && "hover:text-danger cursor-pointer"}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleDirectory(directory.id);
                    }}
                  />
                </span>
              ))
            ) : (
              <span className="text-muted text-sm">
                {t("credentials.selectDirectories")}
              </span>
            )}
          </div>
          <ChevronDown
            size={18}
            className={`text-muted transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        </button>

        {isOpen && (
          <div className="absolute top-[50px] left-0 w-full bg-surface border border-line-strong z-50 shadow-2xl max-h-[200px] overflow-y-auto">
            {directories.map((directory) => (
              <div
                key={directory.id}
                onClick={() => toggleDirectory(directory.id)}
                className="flex items-center justify-between px-4 py-2 hover:bg-surface-raised cursor-pointer text-sm text-secondary transition-colors"
              >
                <span>{directory.name}</span>
                {selectedDirectoriesIds.includes(directory.id) && (
                  <Check size={16} className="text-brand" />
                )}
              </div>
            ))}
            {directories.length === 0 && (
              <div className="p-4 text-muted text-center text-sm">
                {t("credentials.createDirectoryHint")}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
