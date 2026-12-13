import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit";
import { maskLicenseKeyForAudit } from "@/lib/license-key-mask";
import {
  canManageLicenseCategory,
  getUserLicenseCategoryPermissions,
  requirePermissionKey,
} from "@/lib/permissions";
import { createErrorResponse } from "@/lib/error-handler";
import { getTicketFormat, formatPatternToRegex } from "@/lib/integrations";
import { isLicenseAssignable } from "@/lib/license-availability";
import {
  createLicenseAlertNotifications,
  createNotificationsForTrackingUsers,
} from "@/lib/notifications";
import { z } from "zod";
import { getLicenseInventorySettings } from "@/lib/license-inventory-settings-server";

async function createAssignmentSchema() {
  const requestFormat = await getTicketFormat("request");
  const requestPattern = requestFormat
    ? formatPatternToRegex(requestFormat)
    : /^REQ-\d+$/;

  return z.object({
    licenseId: z.string(),
    employeeId: z.string(),
    requestTicket: z.string().regex(requestPattern).optional().nullable(),
    notes: z.string().optional().nullable(),
  });
}

export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey("licenses.view");
    const searchParams = req.nextUrl.searchParams;
    const licenseId = searchParams.get("licenseId");
    const employeeId = searchParams.get("employeeId");
    const categoryIds = await getUserLicenseCategoryPermissions(
      permissions.userId,
    );

    const assignments = await prisma.licenseAssignment.findMany({
      where: {
        ...(licenseId && { licenseId }),
        ...(employeeId && { employeeId }),
        license: {
          categoryId: { in: categoryIds },
        },
      },
      include: {
        license: {
          include: {
            category: true,
            product: true,
          },
        },
        employee: true,
        assignedBy: { select: { id: true, name: true, username: true, deletedAt: true } },
      },
      orderBy: { assignedAt: "desc" },
    });

    return NextResponse.json(assignments);
  } catch (error: any) {
    return createErrorResponse(error, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const [permissions, body, schema, inventorySettings] = await Promise.all([
      requirePermissionKey("licenses.manage"),
      req.json(),
      createAssignmentSchema(),
      getLicenseInventorySettings(),
    ]);
    const data = schema.parse(body);

    const license = await prisma.license.findUnique({
      where: { id: data.licenseId },
      select: {
        id: true,
        categoryId: true,
        status: true,
        expirationDate: true,
        assignedEmployees: { select: { id: true } },
      },
    });

    if (!license) {
      return NextResponse.json({ error: "License not found" }, { status: 404 });
    }

    const canManage = await canManageLicenseCategory(
      permissions,
      license.categoryId,
    );
    if (!canManage) {
      return createErrorResponse(
        "Forbidden: No permission for this category",
        403,
      );
    }

    // Check if assignment already exists
    const existing = await prisma.licenseAssignment.findUnique({
      where: {
        licenseId_employeeId: {
          licenseId: data.licenseId,
          employeeId: data.employeeId,
        },
      },
    });

    if (existing) {
      return NextResponse.json(
        { error: "License already assigned to this employee" },
        { status: 400 },
      );
    }

    if (!isLicenseAssignable(license)) {
      return NextResponse.json(
        { error: "Expired licenses cannot be assigned" },
        { status: 400 },
      );
    }
    if (
      inventorySettings.mode === "DIGITAL" &&
      license.assignedEmployees.length > 0
    ) {
      return NextResponse.json(
        { error: "This digital key or seat is already assigned" },
        { status: 400 },
      );
    }

    const assignment = await prisma.licenseAssignment.create({
      data: {
        licenseId: data.licenseId,
        employeeId: data.employeeId,
        assignedById: permissions.userId,
        requestTicket: data.requestTicket || null,
        notes: data.notes || null,
      },
      include: {
        license: {
          include: {
            category: true,
            product: true,
          },
        },
        employee: true,
        assignedBy: { select: { id: true, name: true, username: true, deletedAt: true } },
      },
    });

    await createAuditLog({
      userId: permissions.userId,
      action: "ASSIGN",
      entity: "License",
      entityId: assignment.license.id,
      details: {
        licenseId: assignment.license.id,
        licenseName: assignment.license.name,
        productId: assignment.license.productId,
        productName:
          assignment.license.product?.name || assignment.license.name,
        licenseKey: maskLicenseKeyForAudit(assignment.license.licenseKey),
        employeeId: assignment.employee.id,
        employeeName: assignment.employee.name,
        requestTicket: assignment.requestTicket,
      },
    });

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    });
    const userName = user?.name || user?.username || "Unknown User";
    const licenseLabel =
      assignment.license.product?.name || assignment.license.name;

    await Promise.all([
      createLicenseAlertNotifications({
        event: "assigned",
        licenseId: assignment.license.id,
        title: `License assigned: ${licenseLabel}`,
        message: `${licenseLabel} assigned to ${assignment.employee.name} by ${userName}`,
        actorUserId: permissions.userId,
        actorName: userName,
        employeeId: assignment.employee.id,
        employeeOfficeId: assignment.employee.officeId,
        metadata: {
          assignmentId: assignment.id,
          requestTicket: assignment.requestTicket,
        },
      }),
      createNotificationsForTrackingUsers(assignment.employee.id, {
        type: "LICENSE_ASSIGNED",
        title: `License Assigned to ${assignment.employee.name}`,
        message: `${licenseLabel} assigned to ${assignment.employee.name} by ${userName}`,
        entity: "License",
        entityId: assignment.license.id,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          assignmentId: assignment.id,
          employeeId: assignment.employee.id,
          officeId: assignment.employee.officeId,
        },
      }),
    ]);

    return NextResponse.json(assignment, { status: 201 });
  } catch (error: any) {
    if (error.name === "ZodError") {
      return NextResponse.json(
        { error: "Validation error", errors: error.errors },
        { status: 400 },
      );
    }
    return createErrorResponse(error, 500);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey("licenses.manage");
    const searchParams = req.nextUrl.searchParams;
    const licenseId = searchParams.get("licenseId");
    const employeeId = searchParams.get("employeeId");
    const requestTicket = searchParams.get("requestTicket");
    const notes = searchParams.get("notes");

    if (!licenseId || !employeeId) {
      return NextResponse.json(
        { error: "licenseId and employeeId are required" },
        { status: 400 },
      );
    }

    const assignment = await prisma.licenseAssignment.findUnique({
      where: {
        licenseId_employeeId: {
          licenseId,
          employeeId,
        },
      },
      include: {
        license: {
          include: { product: true, category: true },
        },
        employee: true,
      },
    });

    if (!assignment) {
      return createErrorResponse("Assignment not found", 404);
    }
    const canManage = await canManageLicenseCategory(
      permissions,
      assignment.license.categoryId,
    );
    if (!canManage) {
      return createErrorResponse(
        "Forbidden: No permission for this category",
        403,
      );
    }

    await prisma.licenseAssignment.delete({
      where: {
        licenseId_employeeId: {
          licenseId,
          employeeId,
        },
      },
    });

    await createAuditLog({
      userId: permissions.userId,
      action: "UNASSIGN",
      entity: "License",
      entityId: assignment.license.id,
      details: {
        licenseId,
        licenseName: assignment.license.name,
        productId: assignment.license.productId,
        productName: assignment.license.product?.name || assignment.license.name,
        categoryId: assignment.license.categoryId,
        categoryName: assignment.license.category.name,
        licenseType: assignment.license.licenseType,
        licenseKey: maskLicenseKeyForAudit(assignment.license.licenseKey),
        employeeId: assignment.employee.id,
        employeeName: assignment.employee.name,
        requestTicket: requestTicket || assignment.requestTicket,
        notes: notes || assignment.notes,
      },
    });

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    });
    const userName = user?.name || user?.username || "Unknown User";
    const licenseLabel =
      assignment.license.product?.name || assignment.license.name;
    await createNotificationsForTrackingUsers(assignment.employee.id, {
      type: "LICENSE_ASSIGNED",
      title: `License Removed from ${assignment.employee.name}`,
      message: `${licenseLabel} removed from ${assignment.employee.name} by ${userName}`,
      entity: "License",
      entityId: licenseId,
      actorUserId: permissions.userId,
      actorName: userName,
      metadata: {
        employeeId,
        officeId: assignment.employee.officeId,
        action: "unassign",
      },
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return createErrorResponse(error, 500);
  }
}
