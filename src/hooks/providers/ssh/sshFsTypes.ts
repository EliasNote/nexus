export interface SshEntry {
  name: string;
  is_dir: boolean;
}

export interface WslDistroInfo {
  name: string;
  homePath: string | null;
}

export interface SshEntryExtended extends SshEntry {
  size?: number;
  modified?: number;
  permissions?: string;
  is_symlink?: boolean;
  symlink_target?: string;
}

export interface SshListDirResponse {
  entries: SshEntry[];
  path: string;
}

export interface SSHConfig {
  host: string;
  username: string;
  path: string;
  password?: string;
  privateKeyPath?: string;
}

export type SshConnectionStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "error";

export interface SshFileBrowserState {
  currentPath: string;
  history: string[];
  historyIndex: number;
  entries: SshEntry[];
  selectedEntry: SshEntry | null;
  selectedEntries: SshEntry[];
  connectionStatus: SshConnectionStatus;
  error: string | null;
  isLoading: boolean;
  operationLoading: Record<string, boolean>;
}

export type SshFileAction =
  | "open"
  | "download"
  | "delete"
  | "rename"
  | "new_folder"
  | "new_file"
  | "copy_path"
  | "refresh";

export interface SshContextMenuItem {
  action: SshFileAction;
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  danger?: boolean;
  separator?: boolean;
}

export interface SshFileOperationOptions {
  basePath: string;
  name: string;
  newName?: string;
  content?: string;
}

export interface SshOperationResult {
  success: boolean;
  message?: string;
  entry?: SshEntry;
}

export interface SshFileBrowserProps {
  initialPath?: string;
  onFileOpen?: (entry: SshEntry, fullPath: string) => void;
  onFileDownload?: (entry: SshEntry, fullPath: string) => void;
  onFileDelete?: (entry: SshEntry, fullPath: string) => Promise<void>;
  onFileRename?: (entry: SshEntry, fullPath: string, newName: string) => Promise<void>;
  onNewFolder?: (basePath: string, folderName: string) => Promise<void>;
  onNewFile?: (basePath: string, fileName: string, content: string) => Promise<void>;
  onError?: (error: string) => void;
  filesOnly?: boolean;
  foldersOnly?: boolean;
  multiSelect?: boolean;
  height?: string;
  className?: string;
}

export interface UseSshFsReturn {
  state: SshFileBrowserState;
  navigate: (path: string) => Promise<void>;
  goBack: () => Promise<void>;
  goForward: () => Promise<void>;
  refresh: () => Promise<void>;
  createFolder: (name: string) => Promise<void>;
  createFile: (name: string, content?: string) => Promise<void>;
  deleteEntries: (entries: SshEntry[]) => Promise<void>;
  renameEntry: (entry: SshEntry, newName: string) => Promise<void>;
  selectEntry: (entry: SshEntry | null, multi?: boolean) => void;
  clearSelection: () => void;
  connect: (config: SSHConfig) => Promise<void>;
  disconnect: () => Promise<void>;
  isConnected: () => boolean;
}

export type SshKeyboardShortcut =
  | "Enter"
  | "Backspace"
  | "Delete"
  | "F2"
  | "Escape"
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Home"
  | "End"
  | "Ctrl+A"
  | "Ctrl+C"
  | "Ctrl+V";

export interface SshIconMap {
  [extension: string]: React.ReactNode;
  folder: React.ReactNode;
  file: React.ReactNode;
  symlink: React.ReactNode;
}