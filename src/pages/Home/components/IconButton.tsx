import { useState, type ReactNode } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { StorageProvider } from "@/hooks/types";
import { useCloudStore } from "@/hooks/useCloudStore";
import { useGoogleSession } from "@/hooks/providers/google/useGoogleDrive";
import { GitSteps } from "./Git/GitSteps";
import { saveSettings } from "@/config/settingsStore";
import { logger } from "@/utils/logger";
import { useTranslation } from "react-i18next";
import { SshSteps } from "./Ssh/SshStepts";

type IconButtonProps = {
  id?: StorageProvider;
  icon: ReactNode;
  title?: string;
  subtitle?: string;
};

type IconButtonViewProps = IconButtonProps & {
  onClick: () => void;
};

const IconButtonView = ({
  id,
  icon,
  title,
  subtitle,
  onClick,
}: IconButtonViewProps) => {
  const { t } = useTranslation();
  const activeProvider = useCloudStore((state) => state.activeProvider);
  const vaultPath = useCloudStore((state) => state.vaultPath);
  const isActive = activeProvider === id;

  return (
    <button
      onClick={onClick}
      aria-pressed={isActive}
      className={`home-neutral-surface relative flex min-h-[63px] w-full cursor-pointer items-center justify-between overflow-hidden border bg-surface p-[14px] text-left transition-colors ${
        isActive
          ? "border-line-focus"
          : "border-line hover:border-line-strong"
      }`}
    >
      {isActive && (
        <span className="home-provider-accent absolute inset-y-0 left-0 w-[2px] bg-brand" />
      )}

      <div className="flex min-w-0 flex-1 flex-row items-center gap-[14px]">
        <div className="flex h-[35px] w-[35px] shrink-0 flex-row items-center justify-center border border-line-strong bg-surface-low">
          {icon}
        </div>

        <div className="flex min-w-0 flex-col items-start justify-center gap-1 leading-tight">
          {title && (
            <span className="text-[14px] font-bold text-primary">
              {title}
            </span>
          )}

          <div className="flex flex-col items-start">
            {subtitle && (
              <span className="text-[12px] text-faint">
                {subtitle}
              </span>
            )}

            {id === "local" && vaultPath && (
              <span
                className="mt-0.5 max-w-[230px] truncate font-mono text-[12px] text-faint"
                title={vaultPath}
              >
                {vaultPath}
              </span>
            )}
          </div>
        </div>
      </div>

      {isActive && (
        <span className="ml-3 flex items-center gap-2 text-[12px] font-bold text-muted">
          <span className="h-1.5 w-1.5 bg-green-500" />
          {t("cloud.active")}
        </span>
      )}
    </button>
  );
};

const GoogleIconButton = (props: IconButtonProps) => {
  const googleSession = useGoogleSession();
  const setActiveProvider = useCloudStore((state) => state.setActiveProvider);

  const handleClick = async () => {
    try {
      const result = await googleSession.connect();

      if (result) {
        setActiveProvider("google");
        logger.info("Conectado ao Google");
      }
    } catch (error) {
      logger.error("Erro ao conectar ao provedor google", error);
    }
  };

  return <IconButtonView {...props} onClick={handleClick} />;
};

const DesktopIconButton = (props: IconButtonProps) => {
  const { id } = props;
  const [openGitSteps, setOpenGitSteps] = useState(false);
  const [openSshSteps, setOpenSshSteps] = useState(false);

  const handleClick = async () => {
    try {
      switch (id) {
        case "git":
          setOpenGitSteps(true);
          return;

        case "local": {
          const selected = await open({
            directory: true,
            multiple: false,
            recursive: true,
          });

          if (!selected || Array.isArray(selected)) return;

          useCloudStore.getState().setVaultPath(selected);
          await saveSettings(selected, "local");
          useCloudStore.getState().setActiveProvider("local");
          logger.info("Conectado ao armazenamento local");
          return;
        }

        case "ssh":
          setOpenSshSteps(true);
          return;
      }
    } catch (error) {
      logger.error(`Erro ao conectar ao provedor ${id}`, error);
    }
  };

  return (
    <>
      <IconButtonView {...props} onClick={handleClick} />

      {openGitSteps && (
        <GitSteps onClose={() => setOpenGitSteps(false)} />
      )}
      {openSshSteps && (
        <SshSteps onClose={() => setOpenSshSteps(false)} />
      )}
    </>
  );
};

export const IconButton = (props: IconButtonProps) => {
  if (props.id === "google") {
    return <GoogleIconButton {...props} />;
  }

  return <DesktopIconButton {...props} />;
};
