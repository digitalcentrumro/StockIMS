"use client";
import { useQuery } from "@tanstack/react-query";
import {
  DEFAULT_LICENSE_INVENTORY_SETTINGS,
  type LicenseInventorySettings,
} from "@/lib/license-inventory-settings";

export function useLicenseInventorySettings() {
  const query = useQuery<LicenseInventorySettings>({
    queryKey: ["license-inventory-settings"],
    queryFn: async () => {
      const response = await fetch("/api/settings/license-inventory");
      return response.ok
        ? response.json()
        : { ...DEFAULT_LICENSE_INVENTORY_SETTINGS };
    },
    staleTime: 60_000,
  });
  return query.data || { ...DEFAULT_LICENSE_INVENTORY_SETTINGS };
}
