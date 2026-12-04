import {
  LayoutGrid,
  Star,
  Trash2,
  Binary,
  Shield,
  CloudCheck,
  CloudOff,
  CloudUpload,
  LogOut,
  Settings,
} from "lucide-react";
import { motion } from "motion/react";
import type { TFunction } from "i18next";

export const SIDEBAR_BUTTONS_IDS = {
  all: "all",
  favorites: "favorites",
  trash: "trash",
  generator: "generator",
  audit: "audit",
  config: "config",
};

export const defaults = (iconsSize: number, t: TFunction) => [
  {
    id: SIDEBAR_BUTTONS_IDS.all,
    title: t("dashboard.allItems"),
    icon: <LayoutGrid size={iconsSize} />,
  },
  {
    id: SIDEBAR_BUTTONS_IDS.favorites,
    title: t("dashboard.favorites"),
    icon: <Star size={iconsSize} />,
  },
  {
    id: SIDEBAR_BUTTONS_IDS.trash,
    title: t("dashboard.trash"),
    icon: <Trash2 size={iconsSize} />,
  }
];

export const tools = (iconsSize: number, t: TFunction) => [
  {
    id: SIDEBAR_BUTTONS_IDS.generator,
    title: t("dashboard.generator"),
    icon: <Binary size={iconsSize} />,
  },
  {
    id: SIDEBAR_BUTTONS_IDS.audit,
    title: t("dashboard.audit"),
    icon: <Shield size={iconsSize} />,
  },
];

const cloudIcons = (iconsSize: number) => ({
  synced: <CloudCheck size={iconsSize} />,
  unsynced: (
    <motion.div
      animate={{ x: [0, -2, 2, -2, 0] }}
      transition={{
        repeat: Infinity,
        repeatDelay: 4,
        duration: 0.4,
      }}
    >
      <CloudOff size={iconsSize} />
    </motion.div>
  ),
  isSaving: (
    <motion.div
      animate={{ y: [0, -3, 0] }}
      transition={{ repeat: Infinity, duration: 1 }}
    >
      <CloudUpload size={iconsSize} />
    </motion.div>
  ),
});

export const footers = (
  iconsSize: number,
  isPendingSync: boolean,
  isSaving: boolean,
  t: TFunction,
) => [
  {
    id: "sync",
    title: t("dashboard.sync"),
    icon: cloudIcons(iconsSize)[
      isSaving ? "isSaving" : isPendingSync ? "unsynced" : "synced"
    ],
  },
  {
    id: "config",
    title: t("dashboard.settings"),
    icon: <Settings size={iconsSize} />,
  },
  {
    id: "logout",
    title: t("dashboard.logout"),
    icon: <LogOut size={iconsSize} />,
  },
];

export const getAllButtons = (
  iconsSize: number,
  isPendingSync: boolean,
  isSaving: boolean,
  t: TFunction,
) => ({
  defaults: defaults(iconsSize, t),
  tools: tools(iconsSize, t),
  footers: footers(iconsSize, isPendingSync, isSaving, t),
});
