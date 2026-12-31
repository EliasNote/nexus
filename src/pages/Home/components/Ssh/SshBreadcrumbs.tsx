import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, HardDrive, Pencil, Terminal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getSshRootPath, isWslUncPath, normalizeSshPath } from "./sshPaths";

export interface BreadcrumbSegment {
  name: string;
  path: string;
}

export interface SshBreadcrumbsProps {
  currentPath: string;
  segments?: BreadcrumbSegment[];
  onNavigate: (path: string) => void;
  editable?: boolean;
  editTriggerKey?: number;
  className?: string;
}

export function SshBreadcrumbs({
  currentPath,
  segments: providedSegments,
  onNavigate,
  editable = true,
  editTriggerKey = 0,
  className = "",
}: SshBreadcrumbsProps) {
  const { i18n } = useTranslation();
  const isEn = i18n.resolvedLanguage?.startsWith("en") ?? false;

  const [isEditing, setIsEditing] = useState(false);
  const [draftPath, setDraftPath] = useState(currentPath);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftPath(currentPath);
    setIsEditing(false);
  }, [currentPath]);

  useEffect(() => {
    if (editTriggerKey > 0 && editable) {
      setDraftPath(currentPath);
      setIsEditing(true);
    }
  }, [editTriggerKey, editable, currentPath]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  useEffect(() => {
    if (!isEditing && scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, [currentPath, isEditing]);

  const rootPath = useMemo(() => getSshRootPath(currentPath), [currentPath]);
  const isWslPath = useMemo(() => isWslUncPath(currentPath), [currentPath]);

  const computedSegments = useMemo<BreadcrumbSegment[]>(() => {
    const clean = normalizeSshPath(currentPath);
    if (isWslPath) {
      const rest = clean.slice(rootPath.length);
      const parts = rest.split("/").filter(Boolean);
      return parts.map((part, index) => ({
        name: part,
        path: `${rootPath}/${parts.slice(0, index + 1).join("/")}`,
      }));
    }
    const parts = clean.split("/").filter(Boolean);
    return parts.map((part, index) => ({
      name: part,
      path: "/" + parts.slice(0, index + 1).join("/"),
    }));
  }, [currentPath, isWslPath, rootPath]);

  const segments = providedSegments ?? computedSegments;

  const commitPath = () => {
    const trimmed = draftPath.trim();
    setIsEditing(false);
    if (trimmed) {
      const normalized = normalizeSshPath(trimmed);
      if (normalized !== currentPath) {
        onNavigate(normalized);
        return;
      }
    }
    setDraftPath(currentPath);
  };

  if (isEditing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          commitPath();
        }}
        className={`flex h-8 min-w-0 flex-1 items-center border border-line-focus bg-surface px-2.5 ${className}`}
      >
        <HardDrive className="mr-2 h-3.5 w-3.5 shrink-0 text-brand" />
        <input
          ref={inputRef}
          type="text"
          value={draftPath}
          onChange={(e) => setDraftPath(e.target.value)}
          onBlur={commitPath}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraftPath(currentPath);
              setIsEditing(false);
            }
          }}
          className="w-full bg-transparent text-xs text-primary outline-none placeholder:text-faint"
          aria-label={isEn ? "Remote directory path" : "Caminho do diretório remoto"}
        />
      </form>
    );
  }

  return (
    <div
      className={`group flex h-8 min-w-0 flex-1 items-center border border-line-strong bg-surface px-1.5 transition-colors hover:border-line-focus ${className}`}
      aria-label={isEn ? "Path bar" : "Barra de endereço"}
    >
      <div
        ref={scrollRef}
        onClick={(e) => {
          if (editable && e.target === e.currentTarget) {
            setIsEditing(true);
          }
        }}
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto no-scrollbar"
      >
        <button
          type="button"
          onClick={() => onNavigate(rootPath)}
          className={`flex shrink-0 cursor-pointer items-center gap-1 px-1.5 py-1 text-xs transition-colors ${
            currentPath === rootPath
              ? "bg-selected font-bold text-primary"
              : "text-muted hover:bg-surface-raised hover:text-primary"
          }`}
          title={rootPath}
          aria-label={
            isWslPath
              ? "Linux (WSL)"
              : isEn
                ? "Root directory"
                : "Raiz"
          }
        >
          {isWslPath ? (
            <Terminal className="h-3.5 w-3.5 text-brand" />
          ) : (
            <HardDrive className="h-3.5 w-3.5 text-brand" />
          )}
          <span>{isWslPath ? "Linux (WSL)" : "/"}</span>
        </button>

        {segments.map((segment, index) => {
          const isLast = index === segments.length - 1;
          return (
            <span
              key={segment.path}
              className="flex shrink-0 items-center gap-0.5"
            >
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 text-faint"
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={() => {
                  if (isLast && editable) {
                    setIsEditing(true);
                  } else {
                    onNavigate(segment.path);
                  }
                }}
                className={`max-w-[160px] truncate px-1.5 py-1 text-xs transition-colors ${
                  isLast
                    ? "cursor-text font-bold text-primary hover:bg-surface-raised"
                    : "cursor-pointer text-muted hover:bg-surface-raised hover:text-primary"
                }`}
                aria-current={isLast ? "location" : undefined}
                title={segment.path}
              >
                {segment.name}
              </button>
            </span>
          );
        })}
      </div>

      {editable && (
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          className="ml-1 shrink-0 cursor-pointer p-1 text-faint opacity-70 transition-opacity hover:bg-surface-raised hover:text-primary group-hover:opacity-100"
          title={isEn ? "Edit path (Ctrl+L)" : "Editar caminho (Ctrl+L)"}
          aria-label={isEn ? "Edit path" : "Editar caminho"}
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}