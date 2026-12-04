import { motion, AnimatePresence } from "motion/react";
import {
  CheckCircle2,
  Dot,
  Folder as FolderIcon,
  Minus,
  Plus,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useStorageSync } from "@/hooks/useStorageSync";
import { useSaveNow } from "@/hooks/useSave";
import { useVaultActions } from "@/hooks/useVaultActions";
import { logger } from "@/utils/logger";
import { useCloudStore } from "@/hooks/useCloudStore";
import type { Directory } from "@/utils/vault";
import { Button } from "./Button";
import { getAllButtons, SIDEBAR_BUTTONS_IDS } from "./Buttons";
import { useTranslation } from "react-i18next";

const Sidebar = ({
  selected,
  setSelected,
  directories,
}: {
  selected: number | string;
  setSelected: (id: number | string) => void;
  directories: Directory[];
}) => {
  const { t } = useTranslation();
  const { disconnect } = useStorageSync();
  const [newDirectory, setNewDirectory] = useState("");
  const [isAddDirectory, setIsAddDirectory] = useState(false);
  const { isPendingSync, setIsPendingSync, isSaving } = useCloudStore(
    (state) => state,
  );
  const [isLogoutPending, setIsLogoutPending] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);
  const { saveVault } = useVaultActions();
  const saveNow = useSaveNow();

  const iconsSize = 20;
  const { defaults, tools, footers } = getAllButtons(
    iconsSize,
    isPendingSync,
    isSaving,
    t,
  );

  const { createDirectory, renameDirectory, deleteDirectory } = useVaultActions();

  const onSave = async () => {
    await createDirectory(newDirectory);
    setNewDirectory("");
    setIsAddDirectory(false);
  };

  const handleDeleteDirectory = async (directory: Directory) => {
    const shouldDelete = window.confirm(
      t("dashboard.directoryDelete", { name: directory.name }),
    );
    if (!shouldDelete) return;

    await deleteDirectory(directory.id);
    if (selected === directory.id) setSelected(SIDEBAR_BUTTONS_IDS.all);
  };

  const verifyLogout = () => {
    if (isPendingSync) setIsLogoutPending(true);
    else disconnect();
  };

  const handleLogout = async () => {
    setIsSyncing(true);
    setSyncSuccess(false);

    try {
      if (isPendingSync) {
        await saveVault();
        setIsPendingSync(false);
        setSyncSuccess(true);

        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      disconnect();
    } catch (e) {
      logger.error("Falha ao desconectar armazenamento", e);
      setIsSyncing(false);
      setSyncSuccess(false);
    }
  };

  const handleLogoutWithoutSync = () => {
    setIsPendingSync(false);
    disconnect();
  };

  // Serve para carregar a imagem antes de exibir no carregamento, sem isso, a imagem só carrega na metade do salvamento
  useEffect(() => {
    const image = new Image();
    image.src = "/loading.webp";
    image.decode().catch(() => {});
  }, []);

  return (
    <section className="nexus-sidebar bg-navigation flex flex-col gap-[20px] items-start border-r border-line h-full overflow-hidden max-w-[248px] w-full">
      <div className="w-full">
        <div className="nexus-brand-panel flex items-center gap-[10px] justify-center h-[60px] py-[20px]">
          <img src="/logo.svg" alt="Logo" className="nexus-logo w-[40px]" />
          <h1 className="text-primary font-bold text-[22px]">Nexus</h1>
        </div>
        <hr className="w-full text-line" />
      </div>
      <div className="flex flex-col gap-[5px]">
        {defaults.map((button) => (
          <Button
            key={button.id}
            id={button.id}
            selectedId={selected}
            title={button.title}
            setSelected={setSelected}
            icon={button.icon}
          />
        ))}
      </div>
      <div className="flex flex-col gap-[10px]">
        <div className="text-primary font-medium text-[16px] flex flex-row">
          <Dot />
          <span>{t("dashboard.tools")}</span>
        </div>
        <div className="flex flex-col gap-[5px]">
          {tools.map((button) => (
            <Button
              key={button.id}
              id={button.id}
              selectedId={selected}
              title={button.title}
              setSelected={setSelected}
              icon={button.icon}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-[10px] w-full flex-1 min-h-0">
        <div className="text-primary font-medium text-[16px] flex flex-row pr-2">
          <Dot />
          <div className="flex items-center justify-between w-full">
            <span>{t("dashboard.directories")}</span>
            <motion.button
              className="cursor-pointer text-secondary hover:text-navigation-accent"
              whileHover={{ rotate: 180 }}
              onClick={() => setIsAddDirectory(!isAddDirectory)}
            >
              {isAddDirectory ? <Minus size={22} /> : <Plus size={22} />}
            </motion.button>
          </div>
        </div>
        <div className="flex flex-col gap-[5px] overflow-y-auto overflow-x-hidden flex-1">
          {isAddDirectory && (
            <div className="flex flex-col gap-2 items-center px-2">
              <input
                type="text"
                value={newDirectory}
                onChange={(e) => setNewDirectory(e.target.value)}
                className="bg-surface text-primary px-2 py-1.5 outline-none border border-line-strong focus:border-navigation-accent text-sm w-full"
                placeholder={t("dashboard.newDirectory")}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    onSave();
                  } else if (e.key === "Escape") {
                    setIsAddDirectory(false);
                    setNewDirectory("");
                  }
                }}
              />
              <button
                className="px-5 py-1.5 bg-navigation-action text-white font-medium hover:bg-navigation-action-hover transition-colors text-sm cursor-pointer"
                onClick={onSave}
              >
                {t("dashboard.confirm")}
              </button>
            </div>
          )}
          {directories.map((directory) => (
            <Button
              key={directory.id}
              id={directory.id}
              selectedId={selected}
              title={directory.name}
              setSelected={setSelected}
              icon={<FolderIcon size={20} />}
              isDirectory={true}
              onRenameDirectory={(name) => renameDirectory(directory.id, name)}
              onDeleteDirectory={() => handleDeleteDirectory(directory)}
            />
          ))}
        </div>
      </div>

      <hr className="w-full text-line mt-[-20px] mb-[-15px]" />
      <div className="flex flex-col w-full gap-2 ">
        {footers.map((item, index) => (
          <Button
            key={item.id}
            id={item.id}
            selectedId={selected}
            title={item.title}
            onClick={() => {
              if (footers.length - 1 === index) verifyLogout();
              if (isPendingSync && !isSaving && item.id === "sync")
                saveNow();
            }}
            setSelected={setSelected}
            icon={item.icon}
            isSyncButton={item.id === "sync"}
            isSyncButtonAllowed={isPendingSync && !isSaving}
          />
        ))}
      </div>

      <AnimatePresence>
        {isLogoutPending && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50"
              onClick={() => !isSyncing && setIsLogoutPending(false)}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: -20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -20 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 flex items-center justify-center z-50 pointer-events-none"
            >
              <div
                className="pointer-events-auto flex flex-col gap-4 p-5 bg-surface border border-line-strong shadow-xl w-full max-w-sm mx-4"
                onClick={(e) => e.stopPropagation()}
              >
                {isSyncing ? (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center gap-4 py-6"
                  >
                    <div className="flex gap-3 items-center">
                      {syncSuccess ? (
                        <motion.div
                          initial={{ scale: 0 }}
                          animate={{ scale: 1.25 }}
                          transition={{
                            type: "spring",
                            stiffness: 200,
                            damping: 20,
                          }}
                        >
                          <CheckCircle2 size={24} className="text-success" />
                        </motion.div>
                      ) : (
                        <img src="/loading.webp" className="h-16 w-16 object-contain" alt="loader" />
                      )}
                      <span className="text-primary font-medium">
                        {syncSuccess
                          ? t("dashboard.syncSuccess")
                          : t("dashboard.syncing")}
                      </span>
                    </div>
                    <p className="text-xs text-muted text-center">
                      {syncSuccess
                        ? t("dashboard.preparingToExit")
                        : t("dashboard.savingChanges")}
                    </p>
                  </motion.div>
                ) : (
                  <>
                    <div className="flex flex-col gap-1">
                      <h2 className="text-primary font-semibold text-base">
                        {t("dashboard.syncBeforeExit")}
                      </h2>
                      <p className="text-sm text-muted">
                        {t("dashboard.pendingChanges")}
                      </p>
                    </div>

                    <div className="flex flex-col gap-3">
                      <motion.button
                        className="w-full px-4 py-2.5 border border-brand bg-brand text-white font-medium text-sm cursor-pointer hover:bg-blue-700"
                        onClick={handleLogout}
                        disabled={isSyncing}
                      >
                        {t("dashboard.syncAndExit")}
                      </motion.button>

                      <motion.button
                        className="w-full px-4 py-2.5 border border-line-focus text-primary bg-surface-active hover:bg-surface-strong text-sm  cursor-pointer font-medium"
                        onClick={handleLogoutWithoutSync}
                        disabled={isSyncing}
                      >
                        {t("dashboard.exitWithoutSaving")}
                      </motion.button>

                      <button
                        className="w-full px-4 py-2.5 border border-line-strong text-primary hover:bg-surface-active text-sm font-medium cursor-pointer"
                        onClick={() => setIsLogoutPending(false)}
                        disabled={isSyncing}
                      >
                        {t("dashboard.cancel")}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </section>
  );
};

export default Sidebar;
