import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit";
import { getCurrentUserPermissions, isOwner } from "@/lib/permissions";
import {
  LICENSE_INVENTORY_SETTINGS_NAME,
} from "@/lib/license-inventory-settings";
import { getLicenseInventorySettings } from "@/lib/license-inventory-settings-server";

const schema = z.object({ mode: z.enum(["INFORMATIVE", "DIGITAL"]) });
export async function GET() {
  const permissions = await getCurrentUserPermissions();
  if (!permissions)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await getLicenseInventorySettings());
}
export async function PUT(request: NextRequest) {
  const permissions = await getCurrentUserPermissions();
  if (!permissions || !isOwner(permissions))
    return NextResponse.json(
      { error: "Owner access required" },
      { status: 403 },
    );
  const previous = await getLicenseInventorySettings();
  const data = schema.parse(await request.json());
  const integration = await prisma.integration.upsert({
    where: { name: LICENSE_INVENTORY_SETTINGS_NAME },
    update: { enabled: true, config: JSON.stringify(data) },
    create: {
      name: LICENSE_INVENTORY_SETTINGS_NAME,
      enabled: true,
      config: JSON.stringify(data),
    },
  });
  await createAuditLog({
    userId: permissions.userId,
    action: "UPDATE",
    entity: "Integration",
    entityId: integration.id,
    details: {
      name: "License Inventory Settings",
      previousMode: previous.mode,
      mode: data.mode,
      summary: `Changed License Inventory mode from ${previous.mode} to ${data.mode}. Existing license data remains stored.`,
    },
  });
  return NextResponse.json(data);
}
