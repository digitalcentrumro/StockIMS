export const LICENSE_INVENTORY_SETTINGS_NAME = "license_inventory_settings";
export type LicenseInventoryMode = "INFORMATIVE" | "DIGITAL";
export interface LicenseInventorySettings {
  mode: LicenseInventoryMode;
}
export const DEFAULT_LICENSE_INVENTORY_SETTINGS: LicenseInventorySettings = {
  mode: "DIGITAL",
};

export function normalizeLicenseInventorySettings(
  value: unknown,
): LicenseInventorySettings {
  const config =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return { mode: config.mode === "INFORMATIVE" ? "INFORMATIVE" : "DIGITAL" };
}
