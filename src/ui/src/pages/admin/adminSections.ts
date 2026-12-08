import type { BackupPage } from "./backup/BackupSection";
import type { SettingsSection } from "./SettingsPanel";

export type Section = "connected" | "defaults" | SettingsSection;

export const SECTIONS: readonly Section[] = [
  "connected",
  "notifications",
  "defaults",
  "ai",
  "rendering",
  "custom",
  "backup",
];

export const SECTION_LABELS: Record<Section, string> = {
  connected: "Connected shops",
  notifications: "Notifications",
  defaults: "Listing defaults",
  ai: "AI",
  rendering: "Template rendering",
  custom: "Custom designs",
  backup: "Backup",
};

export const isSettings = (section: Section): section is SettingsSection =>
  section === "notifications" ||
  section === "ai" ||
  section === "rendering" ||
  section === "custom" ||
  section === "backup";

export function address(section: Section, page?: BackupPage): string {
  if (section === "connected") return "?";
  return page === "setup" ? `?section=${section}&page=setup` : `?section=${section}`;
}

export const BACKUP_PAGES = [
  ["status", "Status and history"],
  ["setup", "Setup"],
] as const;
