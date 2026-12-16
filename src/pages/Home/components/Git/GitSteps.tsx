import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertCircle,
  Check,
  FolderOpen,
  Loader2,
  X,
} from "lucide-react";
import {
  checkGitRepo,
  initializeGitRepo,
} from "@/hooks/providers/git/gitSync";
import { formatGitHubRemoteUrl } from "@/utils/utils";
import { useCloudStore } from "@/hooks/useCloudStore";
import { saveSettings } from "@/config/settingsStore";
import { useTranslation } from "react-i18next";

type Step =
  | "select"
  | "github"
  | "loading"
  | "success"
  | "error";

export const GitSteps = ({
  onClose,
}: {
  onClose?: () => void;
}) => {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("select");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [error, setError] = useState("");
  const [directory, setDirectory] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const setVaultPath = useCloudStore((state) => state.setVaultPath);
  const setActiveProvider = useCloudStore((state) => state.setActiveProvider);

  const selectDirectory = async () => {
    setError("");

    try {
      const selected = await open({
        directory: true,
        multiple: false,
        recursive: true,
      });

      if (!selected || Array.isArray(selected)) return;

      setVaultPath(selected);
      setDirectory(selected);
      await saveSettings("git", selected, null);

      const status = await checkGitRepo(selected);
      if (status.isGitRepo) {
        setActiveProvider("git");
        setStep("success");
      } else {
        setStep("github");
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("git.selectFolderError"),
      );

      setStep("error");
    }
  };

  const connectRepository = async () => {
    if (!remoteUrl.trim()) {
      setError(
        t("git.enterUrlError"),
      );

      return;
    }

    const targetDirectory = directory || useCloudStore.getState().vaultPath;
    if (!targetDirectory) {
      setError(t("git.selectFolderError"));
      setStep("error");
      return;
    }

    setStep("loading");
    setIsLoading(true);
    setError("");

    try {
      await initializeGitRepo(
        targetDirectory,
        formatGitHubRemoteUrl(remoteUrl),
      );

      const status = await checkGitRepo(targetDirectory);

      if (!status.isGitRepo) {
        throw new Error(t("git.validateError"));
      }

      setActiveProvider("git");
      setStep("success");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("git.configureError"),
      );

      setStep("error");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="home-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="home-neutral-surface w-full max-w-md border border-line bg-surface-low p-6 text-primary shadow-2xl">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-lg font-bold">
            {t("git.title")}
          </h2>

          {step !== "loading" && (
            <button
              onClick={onClose}
              aria-label={t("git.close")}
              className="text-muted hover:text-primary cursor-pointer"
            >
              <X size={20} />
            </button>
          )}
        </div>

        {step === "select" && (
          <div className="space-y-5">
            <p className="text-sm text-muted">
              {t("git.selectFolder")}
            </p>

            <button
              onClick={selectDirectory}
              className="flex w-full cursor-pointer items-center justify-center gap-2 border border-line-strong bg-surface px-4 py-3 text-sm hover:border-line-focus"
            >
              <FolderOpen size={18} />
              {t("git.chooseFolder")}
            </button>
          </div>
        )}

        {step === "github" && (
          <div className="space-y-4">
            <p className="text-sm text-secondary">
              {t("git.notRepository")}
            </p>

            <input
              value={remoteUrl}
              onChange={(event) =>
                setRemoteUrl(event.target.value)
              }
              placeholder={t("git.repositoryUrl")}
              className="w-full border border-line-strong bg-surface px-3 py-3 text-sm outline-none focus:border-line-focus"
            />

            <button
              onClick={connectRepository}
              disabled={isLoading}
              className="home-primary-action w-full cursor-pointer bg-brand px-4 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("git.configure")}
            </button>
          </div>
        )}

        {step === "loading" && (
          <div className="flex flex-col items-center gap-3 py-8 text-sm text-secondary">
            <Loader2 className="animate-spin" />
            {t("git.configuring")}
          </div>
        )}

        {step === "success" && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-success">
              <Check size={20} />
              {t("git.connected")}
            </div>

            <p className="break-all text-xs text-muted">
              {directory}
            </p>

            <button
              onClick={onClose}
              className="home-primary-action w-full cursor-pointer bg-brand px-4 py-3 text-sm font-bold text-white hover:bg-blue-700"
            >
              {t("git.continue")}
            </button>
          </div>
        )}

        {step === "error" && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 text-danger">
              <AlertCircle
                size={20}
                className="shrink-0"
              />

              <span>{error}</span>
            </div>

            <button
              onClick={() =>
                setStep(directory ? "github" : "select")
              }
              className="w-full cursor-pointer border border-line-strong px-4 py-3 text-sm hover:border-line-focus"
            >
              {t("git.tryAgain")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
