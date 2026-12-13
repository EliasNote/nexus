import { useState } from "react";
import { invoke } from '@tauri-apps/api/core';
import {
  AlertCircle,
  Check,
  FolderOpen,
  Loader2,
  X,
} from "lucide-react";
import { useGitRepository } from "@/hooks/providers/git/useGitRepository";
import { useStorageSync } from "@/hooks/useStorageSync";
import { useCloudStore } from "@/hooks/useCloudStore";
import { useTranslation } from "react-i18next";

type Step =
  | "github"
  | "loading"
  | "success"
  | "error";

export const SshSteps = ({
  onClose,
}: {
  onClose?: () => void;
}) => {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("github");
  const [error, setError] = useState("");
  const [directory, setDirectory] = useState("");
  const setVaultPath = useCloudStore.getState().setVaultPath;

  const [host, setHost] = useState("");
  const [username, setUsername] = useState("");
  const [path, setPath] = useState("");
  const [password, setPassword] = useState("");
  const [privateKeyPath, setPrivateKeyPath] = useState("");
  const [showOptional, setShowOptional] = useState(false);

  const gitRepository = useGitRepository();
  const { connect } = useStorageSync(); // Fazer o connect para ssh

  const connectSSH = async () => {
    if (!host || !username || !path) {
      setError(t("ssh.errorFields"));
      setStep("error");
      return;
    }

    try {
      setStep("loading");

      const result = await invoke("connect_ssh", {
        host,
        username,
        caminho: path,
        password: password.trim() || null,
        privateKeyPath: privateKeyPath.trim() || null,
      });
    } catch (error) {
      console.error("Error connecting via SSH:", error);
      setError(t("ssh.errorConnection"));
      setStep("error");
      return;
    }

    console.log("SSH connection successful");
    setStep("success");

    await new Promise(
        (resolve) => setTimeout(resolve, 750)
    );

    onClose?.();
  }


  return (
    <div className="home-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="home-neutral-surface w-full max-w-md border border-line bg-surface-low p-6 text-primary shadow-2xl">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-lg font-bold">
            {t("ssh.title")}
          </h2>

          {step !== "loading" && (
            <button
              onClick={onClose}
              aria-label={t("ssh.close")}
              className="text-muted hover:text-primary cursor-pointer"
            >
              <X size={20} />
            </button>
          )}
        </div>
        <div className="space-y-4">
            {/* Campos obrigatórios */}
            <input
                value={host}
                onChange={(event) => setHost(event.target.value)}
                placeholder={t("ssh.host")}
                className="w-full border border-line-strong bg-surface px-3 py-3 text-sm outline-none focus:border-line-focus"
            />

            <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder={t("ssh.username")}
                className="w-full border border-line-strong bg-surface px-3 py-3 text-sm outline-none focus:border-line-focus"
            />

            <input
                value={path}
                onChange={(event) => setPath(event.target.value)}
                placeholder={t("ssh.path")}
                className="w-full border border-line-strong bg-surface px-3 py-3 text-sm outline-none focus:border-line-focus"
            />

            {/* Separador visual para os campos opcionais */}
            <div className="pt-1">
                <div className="mb-1 flex items-center gap-3">
                <div className="h-px flex-1 bg-line" />
                <span className="text-xs font-medium uppercase tracking-wider text-muted">
                    {t("ssh.optionalAuth", "Autenticação opcional")}
                </span>
                <div className="h-px flex-1 bg-line" />
                </div>
                <p className="text-center text-xs text-muted">
                {t(
                    "ssh.optionalHint",
                    "Deixe em branco para usar a chave SSH padrão do sistema."
                )}
                </p>
            </div>

            {/* Campo de senha com badge fixa */}
            <div className="relative flex items-center">
                <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t("ssh.password")}
                className="w-full border border-line-strong bg-surface px-3 py-3 pr-24 text-sm outline-none focus:border-line-focus"
                />
                <span className="pointer-events-none absolute right-3 border border-line bg-surface-low px-2 py-0.5 text-[11px] text-muted">
                {t("common.optional", "Opcional")}
                </span>
            </div>

            {/* Campo de chave privada com badge fixa */}
            <div className="relative flex items-center">
                <input
                value={privateKeyPath}
                onChange={(event) => setPrivateKeyPath(event.target.value)}
                placeholder={t("ssh.privateKeyPath")}
                className="w-full border border-line-strong bg-surface px-3 py-3 pr-24 text-sm outline-none focus:border-line-focus"
                />
                <span className="pointer-events-none absolute right-3 border border-line bg-surface-low px-2 py-0.5 text-[11px] text-muted">
                {t("common.optional", "Opcional")}
                </span>
            </div>

            {step === "error" && (
                <div className="flex items-center space-x-2 rounded border border-red-500 bg-red-100 p-2 text-sm text-red-700">
                <AlertCircle size={16} />
                <span>{error}</span>
                </div>
            )}

            {step !== "loading" && step !== "success" && (
                <button
                onClick={connectSSH}
                disabled={gitRepository.isLoading}
                className="home-primary-action w-full cursor-pointer bg-brand px-4 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                {t("ssh.configure")}
                </button>
            )}

            {step === "loading" && (
                <div className="mt-4 flex items-center justify-center space-x-2">
                <Loader2 className="animate-spin" size={20} />
                </div>
            )}

            {step === "success" && (
                <div className="mt-4 flex items-center justify-center space-x-2">
                <Check size={20} className="text-green-500" />
                </div>
            )}
        </div>
      </div>
    </div>
  );
};
