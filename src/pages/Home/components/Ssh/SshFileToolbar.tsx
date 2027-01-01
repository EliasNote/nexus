import type { RefObject } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Folder,
  FolderPlus,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { SshBreadcrumbs } from "./SshBreadcrumbs";
import { useTranslation } from "react-i18next";

export interface SshFileToolbarProps {
  currentPath: string;
  viewMode: "grid" | "list";
  onViewModeChange: (mode: "grid" | "list") => void;
  onNavigate: (path: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  canGoUp?: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onGoUp?: () => void;
  onRefresh: () => void;
  isRefreshing?: boolean;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  showSearch?: boolean;
  onNewFolder?: () => void;
  canCreateFolder?: boolean;
  foldersOnly?: boolean;
  onFoldersOnlyChange?: (value: boolean) => void;
  editAddressTrigger?: number;
  className?: string;
}

export function SshFileToolbar({
  currentPath,
  viewMode,
  onViewModeChange,
  onNavigate,
  canGoBack,
  canGoForward,
  canGoUp = false,
  onGoBack,
  onGoForward,
  onGoUp,
  onRefresh,
  isRefreshing = false,
  searchQuery = "",
  onSearchChange,
  searchInputRef,
  showSearch = true,
  onNewFolder,
  canCreateFolder = true,
  foldersOnly,
  onFoldersOnlyChange,
  editAddressTrigger = 0,
  className = "",
}: SshFileToolbarProps) {
  const { i18n } = useTranslation();
  const isEn = i18n.resolvedLanguage?.startsWith("en") ?? false;

  return (
    <div
      className={`flex flex-wrap items-center gap-2 border-b border-line bg-surface-low px-3 py-2 ${className}`}
      role="toolbar"
      aria-label={isEn ? "Chrome-style SSH toolbar" : "Barra de navegação SSH"}
    >
      {/* Controles de navegação estilo Chrome */}
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onGoBack}
          disabled={!canGoBack}
          className="cursor-pointer p-1.5 text-muted transition-colors hover:bg-surface-raised hover:text-primary disabled:cursor-not-allowed disabled:opacity-30"
          aria-label={isEn ? "Back" : "Voltar"}
          title={isEn ? "Back" : "Voltar"}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onGoForward}
          disabled={!canGoForward}
          className="cursor-pointer p-1.5 text-muted transition-colors hover:bg-surface-raised hover:text-primary disabled:cursor-not-allowed disabled:opacity-30"
          aria-label={isEn ? "Forward" : "Avançar"}
          title={isEn ? "Forward" : "Avançar"}
        >
          <ArrowRight className="h-4 w-4" />
        </button>
        {onGoUp && (
          <button
            type="button"
            onClick={onGoUp}
            disabled={!canGoUp}
            className="cursor-pointer p-1.5 text-muted transition-colors hover:bg-surface-raised hover:text-primary disabled:cursor-not-allowed disabled:opacity-30"
            aria-label={isEn ? "Parent folder (Backspace)" : "Subir pasta (Backspace)"}
            title={isEn ? "Parent folder (Backspace)" : "Subir pasta (Backspace)"}
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="cursor-pointer p-1.5 text-muted transition-colors hover:bg-surface-raised hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={isEn ? "Refresh (F5)" : "Atualizar (F5)"}
          title={isEn ? "Refresh (F5)" : "Atualizar (F5)"}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-brand" : ""}`}
          />
        </button>
      </div>

      {/* Omnibox / Breadcrumb editável */}
      <SshBreadcrumbs
        currentPath={currentPath}
        onNavigate={onNavigate}
        editTriggerKey={editAddressTrigger}
      />

      {/* Busca + Filtro de pastas + Alternância Lista/Grade */}
      <div className="flex shrink-0 items-center gap-1.5">
        {showSearch && (
          <div className="relative w-36 sm:w-44">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange?.(e.target.value)}
              placeholder={isEn ? "Search..." : "Buscar..."}
              className="h-8 w-full border border-line-strong bg-surface pl-7 pr-6 text-xs text-primary outline-none placeholder:text-faint focus:border-line-focus"
              aria-label={isEn ? "Search in folder" : "Buscar na pasta"}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange?.("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer text-muted hover:text-primary"
                aria-label={isEn ? "Clear search" : "Limpar busca"}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {onNewFolder && (
          <button
            type="button"
            onClick={onNewFolder}
            disabled={!canCreateFolder}
            title={isEn ? "New folder (Ctrl+Shift+N)" : "Nova pasta (Ctrl+Shift+N)"}
            aria-label={isEn ? "New folder" : "Nova pasta"}
            className="flex h-8 cursor-pointer items-center gap-1.5 border border-line-strong bg-surface px-2 text-xs text-secondary transition-colors hover:border-line-focus hover:bg-surface-raised hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FolderPlus className="h-3.5 w-3.5 text-brand" />
            <span className="hidden sm:inline">
              {isEn ? "New folder" : "Nova pasta"}
            </span>
          </button>
        )}

        {onFoldersOnlyChange && foldersOnly !== undefined && (
          <button
            type="button"
            onClick={() => onFoldersOnlyChange(!foldersOnly)}
            aria-pressed={foldersOnly}
            title={isEn ? "Show folders only" : "Mostrar somente pastas"}
            className={`flex h-8 cursor-pointer items-center gap-1.5 border px-2 text-xs transition-colors ${
              foldersOnly
                ? "border-brand bg-brand/15 font-bold text-primary light:bg-brand/10"
                : "border-line-strong bg-surface text-muted hover:border-line-focus hover:text-primary"
            }`}
          >
            <Folder className="h-3.5 w-3.5 text-amber-400 light:text-amber-600" />
            <span className="hidden sm:inline">
              {isEn ? "Folders" : "Pastas"}
            </span>
          </button>
        )}

        <div
          className="flex h-8 items-center border border-line-strong bg-surface"
          role="group"
          aria-label={isEn ? "View mode" : "Modo de visualização"}
        >
          <button
            type="button"
            onClick={() => onViewModeChange("list")}
            className={`flex h-full cursor-pointer items-center px-2 transition-colors ${
              viewMode === "list"
                ? "bg-selected text-primary"
                : "text-muted hover:bg-surface-raised hover:text-primary"
            }`}
            aria-label={isEn ? "List view" : "Lista"}
            aria-pressed={viewMode === "list"}
            title={isEn ? "List view" : "Visualização em lista"}
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange("grid")}
            className={`flex h-full cursor-pointer items-center border-l border-line-strong px-2 transition-colors ${
              viewMode === "grid"
                ? "bg-selected text-primary"
                : "text-muted hover:bg-surface-raised hover:text-primary"
            }`}
            aria-label={isEn ? "Grid view" : "Grade"}
            aria-pressed={viewMode === "grid"}
            title={isEn ? "Grid view" : "Visualização em grade"}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}