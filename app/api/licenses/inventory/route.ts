import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  requirePermissionKey,
  getUserLicenseCategoryPermissions,
} from "@/lib/permissions";
import { getLicenseInventorySettings } from "@/lib/license-inventory-settings-server";
import { pageInfo, parsePageParams } from "@/lib/server-pagination";

const categorySelect = {
  id: true,
  name: true,
  iconType: true,
  iconKey: true,
  iconSvg: true,
} satisfies Prisma.LicenseCategorySelect;

const productSelect = {
  id: true,
  name: true,
  categoryId: true,
  imagePath: true,
  category: { select: categorySelect },
  _count: { select: { licenses: true } },
} satisfies Prisma.LicenseProductSelect;

const assignmentSelect = {
  id: true,
  employeeId: true,
  assignedAt: true,
  employee: { select: { id: true, name: true } },
  assignedBy: {
    select: { id: true, name: true, username: true, deletedAt: true },
  },
} satisfies Prisma.LicenseAssignmentSelect;

const licenseSelect = {
  id: true,
  name: true,
  categoryId: true,
  productId: true,
  licenseType: true,
  licenseKey: true,
  expirationDate: true,
  status: true,
  unitCost: true,
  category: { select: categorySelect },
  product: { select: productSelect },
  assignedEmployees: {
    select: assignmentSelect,
    orderBy: { assignedAt: "desc" as const },
  },
} satisfies Prisma.LicenseSelect;

function licenseWhere(
  searchParams: URLSearchParams,
  categoryIds: string[],
): Prisma.LicenseWhereInput {
  const search = searchParams.get("search")?.trim();
  const category = searchParams.get("category") || undefined;
  const product = searchParams.get("product") || undefined;
  const type = searchParams.get("type") || undefined;
  const status = searchParams.get("status") || undefined;
  const assignedTo = searchParams.get("assignedTo") || undefined;
  const assignedBy = searchParams.get("assignedBy") || undefined;
  const validExpiry: Prisma.LicenseWhereInput = {
    OR: [{ expirationDate: null }, { expirationDate: { gte: new Date() } }],
  };
  const and: Prisma.LicenseWhereInput[] = [
    { OR: [{ product: { archived: false } }, { productId: null }] },
  ];

  if (search) {
    and.push({
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { licenseKey: { contains: search, mode: "insensitive" } },
        { product: { name: { contains: search, mode: "insensitive" } } },
        { category: { name: { contains: search, mode: "insensitive" } } },
        { assignedEmployees: { some: { employee: { name: { contains: search, mode: "insensitive" } } } } },
        { assignedEmployees: { some: { assignedBy: { is: { OR: [
          { name: { contains: search, mode: "insensitive" } },
          { username: { contains: search, mode: "insensitive" } },
        ] } } } } },
      ],
    });
  }
  if (status === "EXPIRED") and.push({ expirationDate: { lt: new Date() } });
  if (status === "ASSIGNED") and.push(validExpiry, { assignedEmployees: { some: {} } });
  if (status === "IN_STOCK") and.push(validExpiry, { assignedEmployees: { none: {} } });
  if (assignedTo) and.push({ assignedEmployees: { some: { employeeId: assignedTo } } });
  if (assignedBy) and.push({ assignedEmployees: { some: { assignedById: assignedBy } } });

  return {
    categoryId: { in: category ? categoryIds.filter((id) => id === category) : categoryIds },
    ...(product ? { productId: product } : {}),
    ...(type ? { licenseType: type === "SEAT" ? { not: "KEY" } : "KEY" } : {}),
    AND: and,
  };
}

export async function GET(request: NextRequest) {
  const permissions = await requirePermissionKey("licenses.view");
  const categoryIds = await getUserLicenseCategoryPermissions(permissions.userId);
  const { searchParams } = request.nextUrl;
  const { page, pageSize, skip } = parsePageParams(searchParams, {
    defaultPageSize: 15,
    maxPageSize: 50,
  });
  const settings = await getLicenseInventorySettings();
  const where = licenseWhere(searchParams, categoryIds);

  const [categories, products, recentAssignments] = await Promise.all([
    prisma.licenseCategory.findMany({
      where: { id: { in: categoryIds } },
      select: categorySelect,
      orderBy: { name: "asc" },
    }),
    prisma.licenseProduct.findMany({
      where: { categoryId: { in: categoryIds }, archived: false },
      select: productSelect,
      orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
    }),
    prisma.licenseAssignment.findMany({
      where: { license: { categoryId: { in: categoryIds } } },
      select: assignmentSelect,
      orderBy: { assignedAt: "desc" },
      take: 200,
    }),
  ]);

  const assignees = new Map<string, { value: string; label: string }>();
  const actors = new Map<string, { value: string; label: string }>();
  for (const assignment of recentAssignments) {
    if (assignees.size < 20)
      assignees.set(assignment.employee.id, { value: assignment.employee.id, label: assignment.employee.name });
    if (assignment.assignedBy && actors.size < 20)
      actors.set(assignment.assignedBy.id, {
        value: assignment.assignedBy.id,
        label: assignment.assignedBy.name || assignment.assignedBy.username,
      });
    if (assignees.size >= 20 && actors.size >= 20) break;
  }

  if (settings.mode === "INFORMATIVE") {
    const assignmentWhere: Prisma.LicenseAssignmentWhereInput = {
      license: where,
      ...(searchParams.get("assignedTo") ? { employeeId: searchParams.get("assignedTo")! } : {}),
      ...(searchParams.get("assignedBy") ? { assignedById: searchParams.get("assignedBy")! } : {}),
    };
    const [assignments, totalItems] = await Promise.all([
      prisma.licenseAssignment.findMany({
        where: assignmentWhere,
        select: { ...assignmentSelect, license: { select: licenseSelect } },
        orderBy: [{ assignedAt: "desc" }, { id: "desc" }],
        skip,
        take: pageSize,
      }),
      prisma.licenseAssignment.count({ where: assignmentWhere }),
    ]);
    const licenses = assignments.map(({ license, ...assignment }) => ({
      ...license,
      assignedEmployees: [assignment],
    }));
    return NextResponse.json({
      settings,
      categories,
      products,
      licenses,
      pageInfo: pageInfo(page, pageSize, totalItems),
      facets: { assignees: [...assignees.values()], actors: [...actors.values()] },
    });
  }

  const [licenses, totalItems] = await Promise.all([
    prisma.license.findMany({
      where,
      select: licenseSelect,
      orderBy: [{ product: { name: "asc" } }, { createdAt: "desc" }, { id: "desc" }],
      skip,
      take: pageSize,
    }),
    prisma.license.count({ where }),
  ]);
  return NextResponse.json({
    settings,
    categories,
    products,
    licenses,
    pageInfo: pageInfo(page, pageSize, totalItems),
    facets: { assignees: [...assignees.values()], actors: [...actors.values()] },
  });
}
