import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.view')

    const equipment = await prisma.equipment.findUnique({
      where: { id: params.id },
      include: {
        office: true,
        equipmentType: { select: { name: true } },
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    // Fetch all history events
    const [auditLogsRaw, assignments, transfers, notes, statusHistory, maintenanceRecords] = await Promise.all([
      // Audit logs for equipment
      prisma.auditLog.findMany({
        where: {
          OR: [
            { entity: 'Equipment', entityId: params.id },
            { entity: 'Equipment', entityId: { in: [] } }, // Will be populated below for notes
            { entity: 'Assignment', details: { contains: params.id } },
            { entity: 'Transfer', details: { contains: params.id } },
            { entity: 'OfficeEquipmentAssignment', details: { contains: params.id } },
            { entity: 'InventoryComponent', details: { contains: params.id } },
          ],
        },
        include: {
          user: {
            select: {
              id: true,
              username: true,
              name: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
      // Equipment assignments
      prisma.equipmentAssignment.findMany({
        where: { equipmentId: params.id },
        include: {
          employee: {
            select: {
              id: true,
              name: true,
              office: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
        },
        orderBy: { assignedDate: 'desc' },
      }),
      // Equipment transfers
      prisma.equipmentTransfer.findMany({
        where: { equipmentId: params.id },
        include: {
          fromEmployee: {
            select: {
              id: true,
              name: true,
            },
          },
          toEmployee: {
            select: {
              id: true,
              name: true,
            },
          },
        },
        orderBy: { transferDate: 'desc' },
      }),
      // Equipment notes
      prisma.equipmentNote.findMany({
        where: { equipmentId: params.id },
        include: {
          user: {
            select: {
              id: true,
              username: true,
              name: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      // Status history
      prisma.equipmentStatusHistory.findMany({
        where: { equipmentId: params.id },
        include: {
          user: {
            select: {
              id: true,
              username: true,
              name: true,
            },
          },
        },
        orderBy: { changedAt: 'desc' },
      }),
      prisma.maintenanceRecord.findMany({
        where: { equipmentId: params.id },
        include: {
          attachments: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ])

    // Get assignment and transfer IDs to fetch their audit logs
    const assignmentIds = assignments.map(a => a.id)
    const transferIds = transfers.map(t => t.id)
    
    // Fetch audit logs for assignments and transfers to get user information
    const assignmentTransferAuditLogs = await prisma.auditLog.findMany({
      where: {
        OR: [
          ...(assignmentIds.length > 0 ? [{ entity: 'Assignment', entityId: { in: assignmentIds } }] : []),
          ...(transferIds.length > 0 ? [{ entity: 'Transfer', entityId: { in: transferIds } }] : []),
        ],
      },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            name: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    const maintenanceRecordIds = maintenanceRecords.map((record) => record.id)
    const maintenanceAttachmentIds = maintenanceRecords.flatMap((record) => record.attachments.map((attachment) => attachment.id))
    const maintenanceAuditLogs = maintenanceRecordIds.length || maintenanceAttachmentIds.length
      ? await prisma.auditLog.findMany({
          where: {
            OR: [
              ...(maintenanceRecordIds.length > 0 ? [{ entity: 'MaintenanceRecord', entityId: { in: maintenanceRecordIds } }] : []),
              ...(maintenanceAttachmentIds.length > 0 ? [{ entity: 'MaintenanceAttachment', entityId: { in: maintenanceAttachmentIds } }] : []),
              { entity: 'MaintenanceAttachment', details: { contains: params.id } },
            ],
          },
          include: { user: { select: { id: true, username: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        })
      : []
    
    // Combine all audit logs, removing duplicates by ID
    const auditLogMap = new Map<string, typeof auditLogsRaw[0]>()
    auditLogsRaw.forEach(log => auditLogMap.set(log.id, log))
    assignmentTransferAuditLogs.forEach(log => {
      if (!auditLogMap.has(log.id)) {
        auditLogMap.set(log.id, log)
      }
    })
    maintenanceAuditLogs.forEach(log => {
      if (!auditLogMap.has(log.id)) {
        auditLogMap.set(log.id, log)
      }
    })
    const allAuditLogsRaw = Array.from(auditLogMap.values())

    // Enrich audit logs directly (don't use fetch to avoid circular dependencies)
    // Parse details and create human-readable descriptions with enriched data
    const allAuditLogs = await Promise.all(
      allAuditLogsRaw.map(async (log) => {
        let humanReadableDetails = null
        let enrichedDetails: any = {}
        try {
          const details = log.details ? JSON.parse(log.details) : {}

          if (log.entity === 'InventoryComponent' && log.action === 'INSTALL') {
            if (details.pcBuild && Array.isArray(details.components)) {
              const componentSummary = details.components
                .map((component: { name?: string; role?: string }) => `${component.role || 'Component'}: ${component.name || 'Unknown component'}`)
                .join(', ')
              humanReadableDetails = `Installed ${details.components.length} PC build components${componentSummary ? ` — ${componentSummary}` : ''}`
            } else {
              humanReadableDetails = details.replacedComponentName
                ? `${details.replacedComponentName} was replaced with ${details.componentName}${details.componentRole ? ` (${details.componentRole})` : ''}`
                : `${details.componentName || 'Component'}${details.componentRole ? ` (${details.componentRole})` : ''} was installed`
            }
          }
          if (log.entity === 'InventoryComponent' && (log.action === 'RETURN' || log.action === 'RETIRE')) {
            humanReadableDetails = `${details.componentName || 'Component'} was removed and ${log.action === 'RETURN' ? 'returned to stock' : 'retired'}`
          }
          
          // Enrich RECOVER events with employee and office information
          if (log.action === 'RECOVER' && log.entity === 'Equipment') {
            const fromEmployeeId = details.fromEmployeeId
            const fromEmployee = fromEmployeeId
              ? await prisma.employee.findUnique({
                  where: { id: fromEmployeeId },
                  select: { id: true, name: true, office: { select: { id: true, name: true } } },
                })
              : null
            
            let toEmployee = null
            let toOffice = null
            if (details.recoveryType === 'employee' && details.toEmployeeId) {
              toEmployee = await prisma.employee.findUnique({
                where: { id: details.toEmployeeId },
                select: { id: true, name: true },
              })
            } else if (details.recoveryType === 'office' && details.toOfficeId) {
              toOffice = await prisma.office.findUnique({
                where: { id: details.toOfficeId },
                select: { id: true, name: true },
              })
            }
            
            enrichedDetails = {
              ...details,
              fromEmployee: fromEmployee ? {
                id: fromEmployee.id,
                name: fromEmployee.name,
                office: fromEmployee.office,
              } : null,
              toEmployee: toEmployee ? {
                id: toEmployee.id,
                name: toEmployee.name,
              } : null,
              toOffice: toOffice ? {
                id: toOffice.id,
                name: toOffice.name,
              } : null,
            }
          }
          
          // Enrich CREATE events with office information
          if (log.action === 'CREATE' && log.entity === 'Equipment') {
            const officeId = details.officeId
            const office = officeId
              ? await prisma.office.findUnique({
                  where: { id: officeId },
                  select: { id: true, name: true },
                })
              : null
            
            // Check if equipment was created during onboarding (assignment happened within 1 minute)
            let isOnboarding = false
            let assignedEmployee = null
            if (log.entityId) {
              const assignment = await prisma.equipmentAssignment.findFirst({
                where: { equipmentId: log.entityId },
                include: {
                  employee: {
                    select: { id: true, name: true },
                  },
                },
                orderBy: { assignedDate: 'asc' },
              })
              
              if (assignment) {
                const timeDiff = Math.abs(new Date(assignment.assignedDate).getTime() - new Date(log.createdAt).getTime())
                if (timeDiff < 60000) { // Within 1 minute
                  isOnboarding = true
                  assignedEmployee = assignment.employee
                }
              }
            }
            
            enrichedDetails = {
              ...details,
              office: office,
              isOnboarding: isOnboarding,
              assignedEmployee: assignedEmployee,
            }
          }
          
          // Enrich ASSIGN events with employee and office information
          if (log.action === 'ASSIGN' && log.entity === 'Assignment') {
            const employeeId = details.employeeId
            const employee = employeeId
              ? await prisma.employee.findUnique({
                  where: { id: employeeId },
                  select: { id: true, name: true, office: { select: { id: true, name: true } } },
                })
              : null
            
            // Check if equipment was assigned from office stock
            const equipmentId = details.equipmentId
            let fromOffice = null
            if (equipmentId) {
              // Check if there's a status history entry showing it was IN_STOCK before assignment
              const statusBeforeAssignment = await prisma.equipmentStatusHistory.findFirst({
                where: {
                  equipmentId: equipmentId,
                  toStatus: 'ASSIGNED',
                  changedAt: { lte: log.createdAt },
                },
                orderBy: { changedAt: 'desc' },
              })
              
              if (statusBeforeAssignment && statusBeforeAssignment.fromStatus === 'IN_STOCK') {
                // Get the office where equipment was before assignment
                const equipmentBefore = await prisma.equipment.findFirst({
                  where: { id: equipmentId },
                  select: { officeId: true },
                })
                
                if (equipmentBefore?.officeId) {
                  fromOffice = await prisma.office.findUnique({
                    where: { id: equipmentBefore.officeId },
                    select: { id: true, name: true },
                  })
                }
              }
              
              // Check if equipment was created during onboarding (within 1 minute of assignment)
              const equipment = await prisma.equipment.findUnique({
                where: { id: equipmentId },
                select: { createdAt: true },
              })
              
              if (equipment) {
                const timeDiff = Math.abs(new Date(equipment.createdAt).getTime() - new Date(log.createdAt).getTime())
                // If equipment was created within 1 minute of assignment, it's likely new equipment
                enrichedDetails.isNewEquipment = timeDiff < 60000
              }
            }
            
            enrichedDetails = {
              ...details,
              employee: employee ? {
                id: employee.id,
                name: employee.name,
                office: employee.office,
              } : null,
              fromOffice: fromOffice,
              isNewEquipment: enrichedDetails.isNewEquipment || false,
            }
          }
          
          if (log.action === 'UPDATE' && log.entity === 'Equipment') {
            const changes: string[] = []
            
            if (details.oldLifecycleStartDate !== undefined || details.lifecycleStartDate !== undefined) {
              if (details.lifecycleStartDate && (!details.oldLifecycleStartDate || details.lifecycleStartDate !== details.oldLifecycleStartDate)) {
                const date = new Date(details.lifecycleStartDate)
                changes.push(`Lifecycle start date has been set to ${date.toLocaleDateString('en-GB')}`)
              } else if (!details.lifecycleStartDate && details.oldLifecycleStartDate) {
                changes.push('Lifecycle start date has been removed')
              }
            }
            
            if (details.oldStatus && details.newStatus && details.oldStatus !== details.newStatus) {
              changes.push(`Status changed from ${details.oldStatus} to ${details.newStatus}`)
            }
            
            if (details.statusReason !== undefined && details.statusReason) {
              changes.push(`Status reason: ${details.statusReason}`)
            }
            
            if (details.oldSerialNumber !== undefined && details.serialNumber !== details.oldSerialNumber) {
              changes.push(`Serial number changed from "${details.oldSerialNumber || 'N/A'}" to "${details.serialNumber || 'N/A'}"`)
            }
            
            if (details.oldImei !== undefined && details.imei !== details.oldImei) {
              changes.push(`IMEI changed from "${details.oldImei || 'N/A'}" to "${details.imei || 'N/A'}"`)
            }
            
            if (details.oldOfficeId && details.officeId && details.oldOfficeId !== details.officeId) {
              changes.push('Office changed')
            }
            
            if (details.oldCpu !== undefined && details.cpu !== details.oldCpu) {
              changes.push(`CPU changed from "${details.oldCpu || 'N/A'}" to "${details.cpu || 'N/A'}"`)
            }
            if (details.oldRam !== undefined && details.ram !== details.oldRam) {
              changes.push(`RAM changed from "${details.oldRam || 'N/A'}" to "${details.ram || 'N/A'}"`)
            }
            if (details.oldStorage !== undefined && details.storage !== details.oldStorage) {
              changes.push(`Storage changed from "${details.oldStorage || 'N/A'}" to "${details.storage || 'N/A'}"`)
            }
            if (details.oldGpu !== undefined && details.gpu !== details.oldGpu) {
              changes.push(`GPU changed from "${details.oldGpu || 'N/A'}" to "${details.gpu || 'N/A'}"`)
            }
            
            if (changes.length > 0) {
              humanReadableDetails = changes.join(', ')
            }
          }
        } catch {}
        
        return {
          ...log,
          humanReadableDetails,
          enrichedDetails: Object.keys(enrichedDetails).length > 0 ? enrichedDetails : (log as any).enrichedDetails,
        }
      })
    )

    // Combine all events into a unified timeline
    const timelineEvents: any[] = []
    
    // Track which assignments and transfers we've already added as events
    // to avoid duplicates when we also have audit logs for them
    const addedAssignmentIds = new Set<string>()
    const addedTransferIds = new Set<string>()

    // Add audit log events with detailed information
    // Skip ASSIGN audit logs for assignments - we'll add them as assignment events instead
    // Skip TRANSFER audit logs for transfers - we'll add them as transfer events instead
    allAuditLogs.forEach(log => {
      if (log.entity === 'MaintenanceRecord' || log.entity === 'MaintenanceAttachment') {
        return
      }

      // Skip assignment audit logs - we'll add them as assignment events
      if (log.entity === 'Assignment' && log.action === 'ASSIGN') {
        const assignmentId = log.entityId
        if (assignmentId && assignments.some(a => a.id === assignmentId)) {
          addedAssignmentIds.add(assignmentId)
          return // Skip this audit log, we'll add it as an assignment event
        }
      }
      
      // Transfer audit logs are lifecycle events, not generic audit entries.
      if (log.action === 'TRANSFER') {
        const transferId = log.entityId
        if (log.entity === 'Transfer' && transferId && transfers.some(t => t.id === transferId)) {
          addedTransferIds.add(transferId)
          return // Skip this audit log, we'll add it as a transfer event
        }

        let details: Record<string, any> = {}
        try {
          details = log.details ? JSON.parse(log.details) : {}
        } catch {}
        timelineEvents.push({
          type: 'transfer',
          id: `audit-transfer-${log.id}`,
          action: 'TRANSFER',
          entity: log.entity,
          createdAt: log.createdAt,
          user: log.user,
          fromEmployee: details.fromEmployeeId || details.fromEmployeeName
            ? { id: details.fromEmployeeId || '', name: details.fromEmployeeName || 'Previous employee' }
            : undefined,
          toEmployee: details.toEmployeeId || details.toEmployeeName
            ? { id: details.toEmployeeId || '', name: details.toEmployeeName || 'Destination employee' }
            : undefined,
          fromOffice: details.fromOfficeId || details.fromOfficeName
            ? { id: details.fromOfficeId || '', name: details.fromOfficeName || 'Previous office' }
            : undefined,
          toOffice: details.toOfficeId || details.toOfficeName
            ? { id: details.toOfficeId || '', name: details.toOfficeName || 'Destination office' }
            : undefined,
          notes: details.notes || null,
          requestTicket: details.relatedJiraTicket || details.requestTicket || null,
        })
        return
      }
      
      timelineEvents.push({
        type: 'audit',
        id: log.id,
        action: log.action,
        entity: log.entity,
        createdAt: log.createdAt,
        user: log.user,
        details: log.details,
        humanReadableDetails: (log as any).humanReadableDetails,
        enrichedDetails: (log as any).enrichedDetails,
      })
    })

    // Add assignment events - need to get user from audit logs
    assignments.forEach(assignment => {
      // Find the audit log for this assignment to get the user
      const assignmentAuditLog = allAuditLogs.find(log => 
        log.entity === 'Assignment' && 
        log.entityId === assignment.id &&
        log.action === 'ASSIGN'
      )
      
      timelineEvents.push({
        type: 'assignment',
        id: assignment.id,
        action: 'ASSIGN',
        createdAt: assignment.assignedDate,
        employee: assignment.employee,
        user: assignmentAuditLog?.user || undefined,
        purchaseTicket: assignment.purchaseTicket,
        requestTicket: assignment.requestTicket,
        notes: assignment.notes,
      })
    })

    // Add transfer events - need to get user from audit logs
    transfers.forEach(transfer => {
      // Find the audit log for this transfer to get the user
      const transferAuditLog = allAuditLogs.find(log => 
        log.entity === 'Transfer' && 
        log.entityId === transfer.id &&
        log.action === 'TRANSFER'
      )
      
      timelineEvents.push({
        type: 'transfer',
        id: transfer.id,
        action: 'TRANSFER',
        createdAt: transfer.transferDate,
        fromEmployee: transfer.fromEmployee,
        toEmployee: transfer.toEmployee,
        user: transferAuditLog?.user || undefined,
        notes: transfer.notes,
      })
    })

    // Add note events
    notes.forEach(note => {
      timelineEvents.push({
        type: 'note',
        id: note.id,
        action: 'NOTE_ADDED',
        createdAt: note.createdAt,
        updatedAt: note.updatedAt,
        user: note.user,
        note: note.note,
      })
    })

    const maintenanceAuditLogByRecordId = new Map<string, typeof allAuditLogsRaw[0][]>()
    maintenanceAuditLogs.forEach((log) => {
      let details: Record<string, any> = {}
      try {
        details = log.details ? JSON.parse(log.details) : {}
      } catch {}
      const recordId = log.entity === 'MaintenanceRecord'
        ? log.entityId
        : details.maintenanceRecordId
      if (!recordId) return
      const entries = maintenanceAuditLogByRecordId.get(recordId) || []
      entries.push(log)
      maintenanceAuditLogByRecordId.set(recordId, entries)
    })

    maintenanceRecords.forEach((record) => {
      const recordAuditLogs = maintenanceAuditLogByRecordId.get(record.id) || []
      const createAudit = recordAuditLogs.find((log) => log.entity === 'MaintenanceRecord' && log.action === 'CREATE')
      const returnAudit = recordAuditLogs.find((log) => {
        if (log.entity !== 'MaintenanceRecord' || log.action !== 'UPDATE') return false
        try {
          const details = log.details ? JSON.parse(log.details) : {}
          return details.maintenanceAction === 'RETURN_FROM_REPAIR'
        } catch {
          return false
        }
      })
      const user = createAudit?.user || recordAuditLogs.find((log) => log.user)?.user
      timelineEvents.push({
        type: 'maintenance',
        id: `maintenance-created-${record.id}`,
        action: 'SEND_TO_REPAIR',
        createdAt: record.dateSent,
        user,
        maintenanceRecordId: record.id,
        issue: record.issue,
        provider: record.provider,
        rmaTicket: record.rmaTicket,
        expectedReturn: record.expectedReturn,
        status: record.status,
        attachmentCount: record.attachments.length,
      })

      if (returnAudit || record.returnedAt) {
        let returnDetails: Record<string, any> = {}
        try { returnDetails = returnAudit?.details ? JSON.parse(returnAudit.details) : {} } catch {}
        timelineEvents.push({
          type: 'maintenance',
          id: `maintenance-returned-${record.id}`,
          action: 'RETURN_FROM_REPAIR',
          createdAt: record.returnedAt || returnAudit?.createdAt || record.updatedAt,
          user: returnAudit?.user || user,
          maintenanceRecordId: record.id,
          issue: record.issue,
          resolution: record.resolution || returnDetails.resolution || null,
          cost: record.cost,
          currency: record.currency,
          status: record.status,
        })
      }

      recordAuditLogs.forEach((log) => {
        if (log.entity !== 'MaintenanceRecord' || log.action !== 'UPDATE') return
        let details: Record<string, any> = {}
        try { details = log.details ? JSON.parse(log.details) : {} } catch {}
        if (details.maintenanceAction !== 'EDIT') return
        timelineEvents.push({
          type: 'maintenance',
          id: `maintenance-edited-${log.id}`,
          action: 'EDIT',
          createdAt: log.createdAt,
          user: log.user,
          maintenanceRecordId: record.id,
          issue: details.current?.issue || record.issue,
          changedFields: details.changedFields || [],
          status: record.status,
        })
      })

      if (record.status === 'DELETED' && record.deletedAt) {
        const deleteAudit = recordAuditLogs.find((log) => log.entity === 'MaintenanceRecord' && log.action === 'DELETE')
        timelineEvents.push({
          type: 'maintenance',
          id: `maintenance-deleted-${record.id}`,
          action: 'DELETE',
          createdAt: record.deletedAt,
          user: deleteAudit?.user || user,
          maintenanceRecordId: record.id,
          issue: record.issue,
          status: 'DELETED',
        })
      }
    })

    maintenanceAuditLogs.forEach((log) => {
      if (log.entity !== 'MaintenanceAttachment') return
      let details: Record<string, any> = {}
      try { details = log.details ? JSON.parse(log.details) : {} } catch {}
      const maintenanceRecordId = details.maintenanceRecordId
      if (!maintenanceRecordId) return
      timelineEvents.push({
        type: 'maintenance',
        id: `maintenance-attachment-${log.id}`,
        action: log.action === 'DELETE' ? 'ATTACHMENT_DELETED' : 'ATTACHMENT_ADDED',
        createdAt: log.createdAt,
        user: log.user,
        maintenanceRecordId,
        attachmentName: details.fileName || 'Attachment',
      })
    })

    // Add status history events, but deduplicate with audit log UPDATE events and duplicate status history entries
    // Also enrich with assignment information when status changes to ASSIGNED
    const addedStatusChanges = new Set<string>()
    const addedStatusHistoryIds = new Set<string>()
    
    // Sort status history by changedAt to process in chronological order
    const sortedStatusHistory = statusHistory.toSorted((a, b) => 
      new Date(a.changedAt).getTime() - new Date(b.changedAt).getTime()
    )
    
    sortedStatusHistory.forEach(history => {
      // Skip if we've already processed this exact status history entry
      if (addedStatusHistoryIds.has(history.id)) {
        return
      }
      
      // Create a unique key for this status change (fromStatus, toStatus, timestamp within 1 second, user)
      // This helps identify true duplicates even if they have different IDs
      const statusChangeKey = `${history.fromStatus}-${history.toStatus}-${Math.floor(new Date(history.changedAt).getTime() / 1000)}-${history.changedBy}`
      
      // Skip if we've already added an identical status change
      if (addedStatusChanges.has(statusChangeKey)) {
        return
      }

      const isTransferReason = history.reason?.trim().toLowerCase().startsWith('transferred from ') ?? false
      if (isTransferReason) {
        const relatedTransfer = timelineEvents.some((event) =>
          event.type === 'transfer' &&
          Math.abs(new Date(event.createdAt).getTime() - new Date(history.changedAt).getTime()) < 10000
        )
        if (!relatedTransfer && history.reason) {
          const officeMatch = history.reason.match(/^Transferred from (.+) to (.+)$/i)
          timelineEvents.push({
            type: 'transfer',
            id: `status-transfer-${history.id}`,
            action: 'TRANSFER',
            entity: 'Equipment',
            createdAt: history.changedAt,
            user: history.user,
            fromOffice: officeMatch ? { id: '', name: officeMatch[1] } : undefined,
            toOffice: officeMatch ? { id: '', name: officeMatch[2] } : undefined,
            notes: history.reason,
          })
        }
        return
      }

      // A row whose status did not change is not a status-change event.
      if (history.fromStatus === history.toStatus) {
        return
      }
      
      // Check if there's an audit log UPDATE event for this status change
      const hasAuditLogUpdate = allAuditLogs.some(log => {
        if (log.entity === 'Equipment' && log.action === 'UPDATE') {
          try {
            const details = log.details ? JSON.parse(log.details) : {}
            if (details.oldStatus === history.fromStatus && 
                details.newStatus === history.toStatus &&
                Math.abs(new Date(log.createdAt).getTime() - new Date(history.changedAt).getTime()) < 2000) {
              return true
            }
          } catch {
            // Ignore parse errors
          }
        }
        return false
      })
      
      // Only add status history if there's no corresponding audit log UPDATE
      // (status history has more details like reason, so prefer it)
      if (!hasAuditLogUpdate) {
        // Find related assignment if status changed to ASSIGNED
        let relatedAssignment = null
        if (history.toStatus === 'ASSIGNED') {
          relatedAssignment = assignments.find(a => {
            const timeDiff = Math.abs(new Date(a.assignedDate).getTime() - new Date(history.changedAt).getTime())
            return timeDiff < 10000 // Within 10 seconds
          })
        }
        
        addedStatusChanges.add(statusChangeKey)
        addedStatusHistoryIds.add(history.id)
        timelineEvents.push({
          type: 'status_change',
          id: history.id,
          action: 'STATUS_CHANGE',
          createdAt: history.changedAt,
          user: history.user,
          fromStatus: history.fromStatus,
          toStatus: history.toStatus,
          reason: history.reason,
          employee: relatedAssignment?.employee || undefined,
        })
      }
    })

    // Sort all events by date (newest first)
    timelineEvents.sort((a, b) => {
      const dateA = new Date(a.createdAt).getTime()
      const dateB = new Date(b.createdAt).getTime()
      return dateB - dateA
    })

    return NextResponse.json({
      events: timelineEvents,
      equipment: {
        id: equipment.id,
        name: equipment.equipmentType.name,
        assetTag: equipment.assetTag,
        serialNumber: equipment.serialNumber,
      },
    })
  } catch (error: any) {
    return createErrorResponse(error, 500, 'Failed to fetch equipment history')
  }
}
