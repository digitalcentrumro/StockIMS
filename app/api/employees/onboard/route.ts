import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { z } from 'zod'
import { getTicketFormat, formatPatternToRegex } from '@/lib/integrations'
import { createNewEmployeeNotifications } from '@/lib/notifications'
import { generateAndStoreWorkflowDocument } from '@/lib/workflow-documents'
import { withEquipmentIdentityInTransaction } from '@/lib/equipment-identity'
import {
  isWorkflowFieldEnabled,
  isWorkflowFieldRequired,
  normalizeWorkflowFields,
} from '@/lib/workflow-field-settings'

async function createOnboardingSchema() {
  const [onboardingFormat, purchaseFormat] = await Promise.all([
    getTicketFormat('onboarding'),
    getTicketFormat('purchase'),
  ])

  const onboardingPattern = onboardingFormat ? formatPatternToRegex(onboardingFormat) : /^REQ-\d+$/
  const purchasePattern = purchaseFormat ? formatPatternToRegex(purchaseFormat) : /^PUR-\d+$/

  return z.object({
    employee: z.object({
      name: z.string().min(1, "Employee name is required."),
      jobTitle: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? null : val),
        z.string().nullable().optional()
      ),
      department: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? null : val),
        z.string().max(255).nullable().optional()
      ),
      officeId: z.string().min(1, "Office is required."),
      entity: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? null : val),
        z.string().nullable().optional()
      ),
      startDate: z.string().transform((str) => new Date(str)),
      onboardingTicket: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? null : val),
        z.string().regex(onboardingPattern, "Invalid onboarding ticket format. Expected REQ-XXXX.").nullable().optional()
      ),
      remoteWork: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? null : val),
        z.enum(['Yes', 'No', 'Hybrid']).nullable().optional()
      ),
      lineManager: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? null : val),
        z.string().max(255).nullable().optional()
      ),
    }),
    equipment: z.array(z.object({
      equipmentId: z.string(),
      purchaseTicket: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? null : val),
        z.string().regex(purchasePattern, "Invalid purchase ticket format. Expected PUR-XXXX.").nullable().optional()
      ),
    })).optional(),
    accessories: z.array(z.object({
      accessoryId: z.string(),
    })).optional(),
    newEquipment: z.array(z.object({
      category: z.string(),
      equipmentTypeId: z.string(),
      cpu: z.string().optional().nullable(),
      ram: z.string().optional().nullable(),
      storage: z.string().optional().nullable(),
      gpu: z.string().optional().nullable(),
      customCpu: z.string().optional().nullable(),
      customRam: z.string().optional().nullable(),
      customStorage: z.string().optional().nullable(),
      customGpu: z.string().optional().nullable(),
      purchaseTicket: z.string().regex(purchasePattern, "Invalid purchase ticket format. Expected PUR-XXXX."),
    })).optional(),
    licenses: z.array(z.object({
      licenseId: z.string(),
    })).optional(),
  })
}

export async function POST(req: NextRequest) {
  try {
    const [permissions, body, schema] = await Promise.all([
      requirePermissionKey('onboarding.manage'),
      req.json(),
      createOnboardingSchema(),
    ])
    const data = schema.parse(body)

    requireOfficeAccess(permissions, data.employee.officeId)

    const workflowRows = await prisma.workflowFieldSetting.findMany({
      where: { workflowKey: 'quick_onboarding' },
      orderBy: { displayOrder: 'asc' },
    })
    const workflowFields = normalizeWorkflowFields('quick_onboarding', workflowRows)
    const fieldEnabled = (fieldKey: string) => isWorkflowFieldEnabled(workflowFields, fieldKey)
    const fieldRequired = (fieldKey: string) => isWorkflowFieldRequired(workflowFields, fieldKey)

    const validateConfiguredRequiredField = (value: string | null | undefined, fieldKey: string, label: string) => {
      if (fieldEnabled(fieldKey) && fieldRequired(fieldKey) && !value?.trim()) {
        throw new Error(`${label} is required.`)
      }
    }

    validateConfiguredRequiredField(data.employee.jobTitle || null, 'job_title', 'Job title')
    validateConfiguredRequiredField(data.employee.department || null, 'department', 'Department')
    validateConfiguredRequiredField(data.employee.entity || null, 'entity', 'Entity')
    validateConfiguredRequiredField(data.employee.remoteWork || null, 'remote_work', 'Remote work')
    validateConfiguredRequiredField(data.employee.lineManager || null, 'line_manager', 'Line manager')
    validateConfiguredRequiredField(data.employee.onboardingTicket || null, 'onboarding_ticket', 'Onboarding ticket')

    const equipmentWorkflowEnabled = fieldEnabled('equipment_assignment')
    const licenseWorkflowEnabled = fieldEnabled('license_assignment')
    const normalizedEmployee = {
      name: data.employee.name.trim(),
      jobTitle: fieldEnabled('job_title') ? data.employee.jobTitle?.trim() || 'Not specified' : 'Not specified',
      department: fieldEnabled('department') ? data.employee.department?.trim() || null : null,
      officeId: data.employee.officeId,
      entity: fieldEnabled('entity') ? data.employee.entity || null : null,
      startDate: data.employee.startDate,
      onboardingTicket: fieldEnabled('onboarding_ticket') ? data.employee.onboardingTicket || null : null,
      remoteWork: fieldEnabled('remote_work') ? data.employee.remoteWork || null : null,
      lineManager: fieldEnabled('line_manager') ? data.employee.lineManager?.trim() || null : null,
    }
    let onboardingEquipment = equipmentWorkflowEnabled ? [...(data.equipment ?? [])] : []
    const onboardingAccessories = equipmentWorkflowEnabled ? data.accessories ?? [] : []
    const onboardingNewEquipment = equipmentWorkflowEnabled ? data.newEquipment ?? [] : []
    const onboardingLicenses = licenseWorkflowEnabled ? data.licenses ?? [] : []

    // Transaction timeout set to 60 seconds to allow for complex onboarding operations
    // Users can take as long as needed on the frontend - no timeout restrictions
    const result = await prisma.$transaction(async (tx) => {
      // 1. Create Employee
      const employee = await tx.employee.create({
        data: {
          name: normalizedEmployee.name,
          jobTitle: normalizedEmployee.jobTitle,
          department: normalizedEmployee.department,
          officeId: normalizedEmployee.officeId,
          entity: normalizedEmployee.entity,
          startDate: normalizedEmployee.startDate,
          requestTicket: normalizedEmployee.onboardingTicket,
          remoteWork: normalizedEmployee.remoteWork,
          lineManager: normalizedEmployee.lineManager,
        },
        include: {
          office: true,
        },
      })

      const assignments = []
      
      // 2. Create New Equipment (if any)
      if (onboardingNewEquipment.length > 0) {
        const equipmentTypeIds = onboardingNewEquipment.map((newEq) => newEq.equipmentTypeId)
        const equipmentTypes = await tx.equipmentType.findMany({
          where: { id: { in: equipmentTypeIds } },
          select: { id: true },
        })
        const equipmentTypeMap = new Map(equipmentTypes.map((equipmentType) => [equipmentType.id, equipmentType]))

        for (const newEq of onboardingNewEquipment) {
          const equipmentType = equipmentTypeMap.get(newEq.equipmentTypeId)
          if (!equipmentType) {
            throw new Error(`Equipment type with ID ${newEq.equipmentTypeId} not found.`)
          }
        }

        const createdEquipment = []
        for (const newEq of onboardingNewEquipment) {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Ordered allocation inside one database transaction preserves permanent tag sequences.
          const created = await withEquipmentIdentityInTransaction(
            tx,
            {
              officeId: normalizedEmployee.officeId,
              equipmentTypeId: newEq.equipmentTypeId,
            },
            (identity, client) => client.equipment.create({
              data: {
                equipmentTypeId: newEq.equipmentTypeId,
                officeId: normalizedEmployee.officeId,
                assetTag: identity.assetTag,
                publicQrToken: identity.publicQrToken,
                status: 'IN_STOCK',
                cpu: newEq.cpu || null,
                ram: newEq.ram || null,
                storage: newEq.storage || null,
                gpu: newEq.gpu || null,
                customCpu: newEq.customCpu || null,
                customRam: newEq.customRam || null,
                customStorage: newEq.customStorage || null,
                customGpu: newEq.customGpu || null,
              },
            }),
          )
          createdEquipment.push(created)
        }

        onboardingEquipment = [
          ...onboardingEquipment,
          ...createdEquipment.map((equipment, index) => ({
            equipmentId: equipment.id,
            purchaseTicket: onboardingNewEquipment[index].purchaseTicket,
          })),
        ]
      }

      // 3. Assign Equipment - Batch operations where possible
      if (onboardingEquipment.length > 0) {
        // First, fetch all equipment in one query
        const equipmentIds = onboardingEquipment.map(eq => eq.equipmentId)
        const equipmentList = await tx.equipment.findMany({
          where: { id: { in: equipmentIds } },
          include: {
            equipmentType: true,
            office: true,
          },
        })

        // Create a map for quick lookup
        const equipmentMap = new Map(equipmentList.map(eq => [eq.id, eq]))

        // Verify all equipment exists
        for (const eq of onboardingEquipment) {
          const equipment = equipmentMap.get(eq.equipmentId)
          if (!equipment) {
            throw new Error(`Equipment with ID ${eq.equipmentId} not found.`)
          }
          requireOfficeAccess(permissions, equipment.officeId)
        }

        // Create all assignments
        const assignmentData = onboardingEquipment.map(eq => ({
          equipmentId: eq.equipmentId,
          employeeId: employee.id,
          purchaseTicket: eq.purchaseTicket || null,
          requestTicket: normalizedEmployee.onboardingTicket,
          notes: 'Assigned during onboarding',
          assignedBy: permissions.userId,
        }))

        const createdAssignments = await Promise.all(
          assignmentData.map(data => tx.equipmentAssignment.create({
            data,
            include: {
              equipment: {
                include: {
                  equipmentType: true,
                  office: true,
                },
              },
            },
          }))
        )
        assignments.push(...createdAssignments)

        // Update equipment status and create history for items that need it
        const statusUpdates = []
        const statusHistory = []
        for (const eq of onboardingEquipment) {
          const equipment = equipmentMap.get(eq.equipmentId)!
          if (equipment.status !== 'ASSIGNED') {
            statusUpdates.push(
              tx.equipment.update({
                where: { id: eq.equipmentId },
                data: { status: 'ASSIGNED' },
              })
            )
            statusHistory.push(
              tx.equipmentStatusHistory.create({
                data: {
                  equipmentId: eq.equipmentId,
                  fromStatus: equipment.status,
                  toStatus: 'ASSIGNED',
                  reason: 'Equipment assigned during onboarding',
                  changedBy: permissions.userId,
                },
              })
            )
          }
        }

        // Execute status updates in parallel
        await Promise.all([...statusUpdates, ...statusHistory])
      }

      // 4. Assign accessories in the same transaction as the employee and equipment.
      const accessoryAssignments = []
      if (onboardingAccessories.length > 0) {
        const accessoryIds = onboardingAccessories.map(({ accessoryId }) => accessoryId)
        const accessories = await tx.inventoryAccessory.findMany({
          where: { id: { in: accessoryIds } },
          include: {
            office: true,
            accessoryCategory: true,
            assignments: {
              where: { returnedAt: null },
              select: { id: true },
            },
          },
        })
        const accessoryMap = new Map(accessories.map((accessory) => [accessory.id, accessory]))

        for (const selection of onboardingAccessories) {
          const accessory = accessoryMap.get(selection.accessoryId)
          if (!accessory) {
            throw new Error(`Accessory with ID ${selection.accessoryId} not found.`)
          }
          requireOfficeAccess(permissions, accessory.officeId)
          if (accessory.status !== 'IN_STOCK' || accessory.assignments.length > 0) {
            throw new Error(`${accessory.name} is no longer available in stock.`)
          }
        }

        const createdAccessoryAssignments = await Promise.all(
          onboardingAccessories.map(({ accessoryId }) => tx.accessoryAssignment.create({
            data: {
              accessoryId,
              employeeId: employee.id,
              requestTicket: normalizedEmployee.onboardingTicket,
              notes: 'Assigned during onboarding',
            },
            include: {
              accessory: {
                include: {
                  office: true,
                  accessoryCategory: true,
                },
              },
            },
          }))
        )
        accessoryAssignments.push(...createdAccessoryAssignments)

        await tx.inventoryAccessory.updateMany({
          where: { id: { in: accessoryIds } },
          data: { status: 'ASSIGNED' },
        })
      }

      // 5. Assign Licenses - Batch operations
      const licenseAssignments = []
      if (onboardingLicenses.length > 0) {
        // Fetch all licenses in one query
        const licenseIds = onboardingLicenses.map(lic => lic.licenseId)
        const licenseList = await tx.license.findMany({
          where: { id: { in: licenseIds } },
          include: {
            category: true,
            product: true,
          },
        })

        // Verify all licenses exist
        const licenseMap = new Map(licenseList.map(lic => [lic.id, lic]))
        for (const lic of onboardingLicenses) {
          if (!licenseMap.has(lic.licenseId)) {
            throw new Error(`License with ID ${lic.licenseId} not found.`)
          }
        }

        // Create all license assignments
        const licenseAssignmentData = onboardingLicenses.map(lic => ({
          licenseId: lic.licenseId,
          employeeId: employee.id,
          requestTicket: normalizedEmployee.onboardingTicket,
          notes: 'Assigned during onboarding',
          assignedById: permissions.userId,
        }))

        const createdLicenseAssignments = await Promise.all(
          licenseAssignmentData.map(data => tx.licenseAssignment.create({
            data,
            include: {
              license: {
                include: {
                  category: true,
                  product: true,
                },
              },
            },
          }))
        )
        licenseAssignments.push(...createdLicenseAssignments)
      }

      return { employee, assignments, accessoryAssignments, licenseAssignments }
    }, {
      maxWait: 60000, // Maximum time to wait for a transaction slot (60 seconds)
      timeout: 60000, // Maximum time the transaction can run (60 seconds - very generous)
    })

    // Create audit logs and notifications outside the transaction
    // These don't need to be part of the transaction and can be done asynchronously
    try {
      // Create audit log for employee creation
      await createAuditLog({
        userId: permissions.userId,
        action: 'CREATE',
        entity: 'Employee',
        entityId: result.employee.id,
        details: {
          name: result.employee.name,
          officeId: result.employee.officeId,
          officeName: result.employee.office.name,
          equipmentAssigned: result.assignments.length,
          accessoriesAssigned: result.accessoryAssignments.length,
          licensesAssigned: result.licenseAssignments.length,
          assignedEquipment: result.assignments.map((assignment) => ({
            equipmentId: assignment.equipmentId,
            name: assignment.equipment.equipmentType.name,
            assetTag: assignment.equipment.assetTag,
            serialNumber: assignment.equipment.serialNumber,
          })),
          assignedAccessories: result.accessoryAssignments.map((assignment) => ({
            accessoryId: assignment.accessoryId,
            name: assignment.accessory.name,
            assetTag: assignment.accessory.assetTag,
            serialNumber: assignment.accessory.serialNumber,
          })),
          assignedLicenses: result.licenseAssignments.map((assignment) => ({
            licenseId: assignment.licenseId,
            name: assignment.license.product?.name || assignment.license.name,
          })),
        },
      })

      // Create audit logs for each equipment assignment
      // This ensures assignments show up correctly in Assignments History
      await Promise.all(
        result.assignments.map(async (assignment) => {
          try {
            await createAuditLog({
              userId: permissions.userId,
              action: 'ASSIGN',
              entity: 'Assignment',
              entityId: assignment.id,
              details: {
                assignmentId: assignment.id,
                equipmentId: assignment.equipmentId,
                equipmentTypeName: assignment.equipment.equipmentType.name,
                serialNumber: assignment.equipment.serialNumber || null,
                employeeId: result.employee.id,
                employeeName: result.employee.name,
                officeId: assignment.equipment.officeId,
                officeName: assignment.equipment.office.name,
                purchaseTicket: assignment.purchaseTicket,
                requestTicket: assignment.requestTicket,
                notes: assignment.notes,
              },
            })
          } catch (error) {
            console.error(`Failed to create audit log for assignment ${assignment.id}:`, error)
            // Continue with other assignments even if one fails
          }
        })
      )

      await Promise.all(
        result.accessoryAssignments.map((assignment) => createAuditLog({
          userId: permissions.userId,
          action: 'ASSIGN',
          entity: 'InventoryAccessory',
          entityId: assignment.accessoryId,
          details: {
            assignmentId: assignment.id,
            accessoryId: assignment.accessoryId,
            name: assignment.accessory.name,
            accessoryName: assignment.accessory.name,
            categoryName: assignment.accessory.accessoryCategory?.name || assignment.accessory.category,
            assetTag: assignment.accessory.assetTag,
            serialNumber: assignment.accessory.serialNumber,
            employeeId: result.employee.id,
            employeeName: result.employee.name,
            toEmployeeId: result.employee.id,
            toEmployeeName: result.employee.name,
            officeId: assignment.accessory.officeId,
            officeName: assignment.accessory.office.name,
            requestTicket: assignment.requestTicket,
            notes: assignment.notes,
          },
        }))
      )

      await Promise.all(
        result.licenseAssignments.map((assignment) => createAuditLog({
          userId: permissions.userId,
          action: 'ASSIGN',
          entity: 'License',
          entityId: assignment.licenseId,
          details: {
            assignmentId: assignment.id,
            licenseId: assignment.licenseId,
            licenseName: assignment.license.name,
            productId: assignment.license.productId,
            productName: assignment.license.product?.name || assignment.license.name,
            categoryName: assignment.license.category.name,
            licenseKey: assignment.license.licenseKey,
            employeeId: result.employee.id,
            employeeName: result.employee.name,
            requestTicket: assignment.requestTicket,
            notes: assignment.notes,
          },
        }))
      )
    } catch (error) {
      console.error('Failed to create audit logs:', error)
      // Don't fail the request if audit log fails
    }

    try {
      // Get user name for notification
      const user = await prisma.user.findUnique({
        where: { id: permissions.userId },
        select: { name: true, username: true },
      })
      const userName = user?.name || user?.username || 'Unknown User'
      
      await createNewEmployeeNotifications({
        kind: 'onboard',
        employeeId: result.employee.id,
        employeeName: result.employee.name,
        officeId: result.employee.officeId,
        actorUserId: permissions.userId,
        actorName: userName,
        message: `${result.employee.name} has been onboarded and assigned ${result.assignments.length + result.accessoryAssignments.length} assets and ${result.licenseAssignments.length} licenses by ${userName}`,
      })
    } catch (error) {
      console.error('Failed to create notifications:', error)
      // Don't fail the request if notifications fail
    }

    let workflowDocument = null
    let workflowDocumentError: string | null = null
    try {
      workflowDocument = await generateAndStoreWorkflowDocument({
        employeeId: result.employee.id,
        kind: 'ONBOARDING',
        actorUserId: permissions.userId,
        equipmentIds: result.assignments.map((assignment) => assignment.equipmentId),
        licenseIds: onboardingLicenses.map((license) => license.licenseId),
      })
      await createAuditLog({
        userId: permissions.userId,
        action: 'CREATE',
        entity: 'EmployeeDocument',
        entityId: workflowDocument.id,
        details: {
          employeeId: result.employee.id,
          employeeName: result.employee.name,
          documentType: workflowDocument.documentType,
          fileName: workflowDocument.fileName,
        },
      })
    } catch (error) {
      workflowDocumentError = error instanceof Error ? error.message : 'The onboarding document could not be generated.'
      console.error('Failed to generate onboarding document:', error)
    }

    return NextResponse.json({ ...result, workflowDocument, workflowDocumentError }, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      const errorMessages = error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ')
      console.error('Validation error during onboarding:', error.issues)
      return NextResponse.json({ error: `Validation failed: ${errorMessages}` }, { status: 400 })
    }
    console.error('Error during onboarding:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to onboard employee' },
      { status: 400 }
    )
  }
}
