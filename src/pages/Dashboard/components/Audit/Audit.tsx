import { getCryptoService, useCloudStore } from "@/hooks/useCloudStore";
import {
  AlertCircle,
  Clock,
  Database,
  Files,
  Shield,
  TriangleAlert,
} from "lucide-react";
import { AuditTypeCard } from "./components/AuditTypeCard";
import type { AuditType } from "@/utils/types";
import { useEffect, useState } from "react";
import { logger } from "@/utils/logger";
import { AuditCredential } from "./components/AuditCredential";
import { getReusedColorClass } from "@/utils/utils";
import { useTranslation } from "react-i18next";

export const Audit = ({
  onChangeCredential,
}: {
  onChangeCredential: (credentialId: string) => void;
}) => {
  const { t } = useTranslation();
  const vault = useCloudStore((state) => state.vault);
  const summaryCredentials = useCloudStore((state) => state.summaryVault?.credentials);
  const summaryVault = useCloudStore((state) => state.summaryVault);
  const setSummaryVault = useCloudStore((state) => state.setSummaryVault);
  const [selectedOptionId, setSelectedOptionId] = useState("compromised");
  const [isChecking, setIsChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const auditTypesData: AuditType[] = [
    {
      id: "compromised",
      name: t("audit.compromised"),
      phrase: t("audit.compromisedDescription"),
      icon: Database,
      total:
        summaryCredentials?.filter((credential) => credential.auditInfo?.isCompromised)
          ?.length ?? 0,
    },
    {
      id: "weak",
      name: t("audit.weak"),
      phrase: t("audit.weakDescription"),
      icon: TriangleAlert,
      total:
        summaryCredentials?.filter((credential) => credential.auditInfo?.isWeak)?.length ?? 0,
    },
    {
      id: "reused",
      name: t("audit.reused"),
      phrase: t("audit.reusedDescription"),
      icon: Files,
      total:
        summaryCredentials?.filter((credential) => credential.auditInfo?.reusedsIds?.length)?.length ??
        0,
    },
    {
      id: "renewal",
      name: t("audit.renewal"),
      phrase: t("audit.renewalDescription"),
      icon: Clock,
      total:
        summaryCredentials?.filter((credential) => credential.auditInfo?.isRenewal)?.length ??
        0,
    },
  ];

  const colorClasses: Record<
    string,
    { text: string; border: string; border20: string; bg05: string }
  > = {
    compromised: {
      text: "text-danger",
      border: "border-red-500",
      border20: "border-red-500/20",
      bg05: "bg-red-500/5",
    },
    weak: {
      text: "text-orange-500 [[data-theme=light]_&]:text-orange-700",
      border: "border-orange-500",
      border20: "border-orange-500/20",
      bg05: "bg-orange-500/5",
    },
    reused: {
      text: "text-warning",
      border: "border-yellow-500",
      border20: "border-yellow-500/20",
      bg05: "bg-yellow-500/5",
    },
    renewal: {
      text: "text-muted",
      border: "border-gray-500",
      border20: "border-gray-500/20",
      bg05: "bg-gray-500/5",
    },
  };

  const handleSelectOption = (id: string) => {
    setSelectedOptionId(id);
  };

  const handleCheckPasswords = async () => {
    if (!vault || isChecking) return;

    try {
      setIsChecking(true);
      setCheckError(null);
      const updatedSummary = await getCryptoService().verifyCredentials(vault, summaryVault!);
      setSummaryVault(updatedSummary);
    } catch (error) {
      logger.error("Falha ao verificar senhas vazadas", error);
      setCheckError(t("audit.checkError"));
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    const initAudit = async () => {
      if (vault && summaryVault) {
        await handleCheckPasswords();
      }
    };

    initAudit();
  }, [])

  return (
    <section className="nexus-audit flex flex-col items-center h-full w-full p-10">
      <div className="max-w-[700px] w-full h-full flex flex-col gap-5">
        <div className="flex gap-5 items-center flex-col w-full">
          <div className="flex items-center justify-center w-full">
            <div className="flex gap-1 items-center justify-center">
              <Shield size={32} className="text-brand" />
              <h2 className="text-[24px] text-primary font-bold">
                {t("audit.title")}
              </h2>
            </div>
          </div>
          <div className="flex flex-row w-full border border-line">
            {auditTypesData.map((data, index) => (
              <AuditTypeCard
                className={`${colorClasses[data.id].border} ${colorClasses[data.id].text}`}
                selectedId={selectedOptionId}
                key={index}
                data={data}
                onClick={() => handleSelectOption(data.id)}
              />
            ))}
          </div>
        </div>
        <div className="flex flex-col justify-start gap-3 w-full">
          <div className="flex flex-row border-l-4 border-brand text-primary font-bold pl-2 text-[18px]">
            {t("dashboard.allItems")}
          </div>
          <div
            className={`flex flex-row items-center p-2 gap-2 border text-[12px] ${colorClasses[selectedOptionId].border20} ${colorClasses[selectedOptionId].bg05} ${colorClasses[selectedOptionId].text}`}
          >
            <AlertCircle />
            {checkError ||
              auditTypesData
                .filter((x) => x.id === selectedOptionId)
                .map((data) => data.phrase)}
          </div>
        </div>
        <div className="flex flex-col gap-1 max-h-full overflow-y-auto">
          {summaryCredentials
            ?.filter((x) => !x.isDeleted)
            ?.filter((credential) => {
              if (selectedOptionId === auditTypesData[0].id)
                return credential.auditInfo?.isCompromised;
              if (selectedOptionId === auditTypesData[1].id)
                return credential.auditInfo?.isWeak;
              if (selectedOptionId === auditTypesData[2].id)
                return !!credential.auditInfo?.reusedsIds?.length;
              if (selectedOptionId === auditTypesData[3].id)
                return credential.auditInfo?.isRenewal;
              return true;
            })
            .sort((a, b) => {
              if (selectedOptionId === "reused") {
                const groupA = [...(a.auditInfo?.reusedsIds || [])].sort().join(":");
                const groupB = [...(b.auditInfo?.reusedsIds || [])].sort().join(":");
                return groupA.localeCompare(groupB);
              }
              return 0;
            })
            .map((credential) => (
              <AuditCredential
                key={credential.id}
                credentialSummary={credential}
                onChangeCredential={onChangeCredential}
                reusedColorClass={
                  selectedOptionId === "reused"
                    ? getReusedColorClass(credential.auditInfo?.reusedsIds)
                    : undefined
                }
              />
            ))}
        </div>
      </div>
    </section>
  );
};
