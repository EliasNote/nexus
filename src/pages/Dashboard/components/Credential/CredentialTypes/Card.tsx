import {
  User,
  Key,
  CreditCard,
  Calendar,
  Folder,
  NotepadText,
} from "lucide-react";
import { Input } from "../components/Input";
import { DirectorySelect } from "../components/DirectorySelect";
import { TextArea } from "../components/TextArea";
import type {
  Directory as DirectoryType,
  Credential,
  CreditCardCredential,
} from "@/utils/vault";
import { Date } from "../components/Date";
import { useTranslation } from "react-i18next";

export const Card = ({
  directories,
  isEdit,
  setIsEdit,
  isCreate,
  credential,
  setCredential,
  autoFocusId,
  setAutoFocusId,
}: {
  directories: DirectoryType[];
  isEdit: boolean;
  setIsEdit: (isEdit: boolean) => void;
  isCreate: Credential["type"] | null;
  credential: CreditCardCredential;
  setCredential: React.Dispatch<React.SetStateAction<Credential | null>>;
  autoFocusId: string | null;
  setAutoFocusId: (id: string | null) => void;
}) => {
  const { t } = useTranslation();
  const handleChange = (
    field: keyof CreditCardCredential,
    value: string | string[],
  ) => {
    setCredential((prev) => {
      if (!prev) return prev;
      return { ...prev, [field]: value };
    });
  };

  return (
    <section className="flex flex-1 min-h-full flex-col w-full gap-4 items-center py-10 overflow-y-auto">
      <Input
        disabled={!isEdit}
        placeholder={t("credentials.cardholderPlaceholder")}
        iconTop={User}
        isCopyIcon={true}
        topName={t("credentials.cardholder")}
        value={credential.holderName!}
        onChange={(val) => handleChange("holderName", val)}
        autoFocus={autoFocusId === "holderName"}
        onDoubleClick={() => {
          setAutoFocusId("holderName");
          setIsEdit(true);
        }}
      />
      <Input
        disabled={!isEdit}
        placeholder={t("credentials.cardNumberPlaceholder")}
        isPasswordIcon={true}
        isCopyIcon={true}
        iconTop={CreditCard}
        topName={t("credentials.cardNumber")}
        value={credential.cardNumber}
        onChange={(val) => handleChange("cardNumber", val)}
        autoFocus={autoFocusId === "cardNumber"}
        onDoubleClick={() => {
          setAutoFocusId("cardNumber");
          setIsEdit(true);
        }}
      />
      <Date
        disabled={!isEdit}
        iconTop={Calendar}
        topName={t("credentials.expirationDate")}
        value={credential.expirationDate}
        onChange={(val) => handleChange("expirationDate", val)}
        onDoubleClick={() => {
          setAutoFocusId("expirationDate");
          setIsEdit(true);
        }}
      />
      <Input
        disabled={!isEdit}
        placeholder="CVV"
        isPasswordIcon={true}
        isCopyIcon={true}
        iconTop={Key}
        topName={t("credentials.cvv")}
        value={credential.cvv}
        onChange={(val) => handleChange("cvv", val)}
        autoFocus={autoFocusId === "cvv"}
        onDoubleClick={() => {
          setAutoFocusId("cvv");
          setIsEdit(true);
        }}
      />
      <Input
        disabled={!isEdit}
        placeholder={t("credentials.passwordPlaceholder")}
        isPasswordIcon={true}
        isCopyIcon={true}
        isGenerateIcon={true}
        iconTop={Key}
        topName={t("credentials.password")}
        value={credential.password}
        isEdit={isEdit}
        isCreate={Boolean(isCreate)}
        onChange={(val) => handleChange("password", val)}
        autoFocus={autoFocusId === "password"}
        onDoubleClick={() => {
          setAutoFocusId("password");
          setIsEdit(true);
        }}
      />
      <DirectorySelect
        disabled={!isEdit}
        isEdit={isEdit}
        iconTop={Folder}
        topName={t("credentials.directories")}
        selectedDirectoriesIds={credential.directoriesIds ?? []}
        setSelectedDirectoriesIds={(ids) => handleChange("directoriesIds", ids)}
        directories={directories}
        autoFocus={autoFocusId === "directoriesIds"}
        onDoubleClick={() => {
          setAutoFocusId("directoriesIds");
          setIsEdit(true);
        }}
      />
      <TextArea
        disabled={!isEdit}
        iconTop={NotepadText}
        topName={t("credentials.notes")}
        placeholder={t("credentials.notesPlaceholder")}
        value={credential.notes}
        onChange={(val) => handleChange("notes", val)}
        autoFocus={autoFocusId === "notes"}
        onDoubleClick={() => {
          setAutoFocusId("notes");
          setIsEdit(true);
        }}
      />
    </section>
  );
};
