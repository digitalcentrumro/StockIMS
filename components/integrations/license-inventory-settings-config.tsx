"use client";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/providers/toast-context";
import {
  DEFAULT_LICENSE_INVENTORY_SETTINGS,
  type LicenseInventorySettings,
} from "@/lib/license-inventory-settings";

export function LicenseInventorySettingsConfig({
  onClose,
}: {
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<LicenseInventorySettings>(
    DEFAULT_LICENSE_INVENTORY_SETTINGS,
  );
  const [saving, setSaving] = useState(false);
  const { data } = useQuery<LicenseInventorySettings>({
    queryKey: ["license-inventory-settings"],
    queryFn: async () => {
      const response = await fetch("/api/settings/license-inventory");
      return response.ok ? response.json() : DEFAULT_LICENSE_INVENTORY_SETTINGS;
    },
  });
  useEffect(() => {
    if (data) setDraft(data);
  }, [data]);
  const save = async () => {
    setSaving(true);
    try {
      const response = await fetch("/api/settings/license-inventory", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!response.ok)
        throw new Error(
          (await response.json()).error || "Failed to save settings",
        );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["license-inventory-settings"],
        }),
        queryClient.invalidateQueries({ queryKey: ["license-inventory"] }),
      ]);
      toast.showSuccess("License inventory mode saved.");
      onClose();
    } catch (error) {
      toast.showError(
        error instanceof Error ? error.message : "Failed to save settings",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-4">
      <div>
        <Label>Inventory mode</Label>
        <p className="mt-1 text-xs text-muted-foreground">
          Changing mode never deletes digital keys, dates, costs, or assignment
          history.
        </p>
      </div>
      {(
        [
          {
            mode: "INFORMATIVE",
            title: "Informative License Inventory",
            description:
              "Track reusable license definitions and employee assignments without keys, seats, costs, or expiry details.",
          },
          {
            mode: "DIGITAL",
            title: "Digital License Inventory",
            description:
              "Track individual key or seat records, availability, costs, expiration, and assignment.",
          },
        ] as const
      ).map((option) => (
        <button
          key={option.mode}
          type="button"
          onClick={() => setDraft({ mode: option.mode })}
          className={`w-full rounded-lg border p-4 text-left transition-colors ${draft.mode === option.mode ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40"}`}
        >
          <div className="font-semibold">{option.title}</div>
          <div className="mt-1 text-sm text-muted-foreground">
            {option.description}
          </div>
        </button>
      ))}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}
