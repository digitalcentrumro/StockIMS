-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "username" TEXT NOT NULL,
    "password" TEXT,
    "avatar" TEXT,
    "authProvider" TEXT,
    "roleId" TEXT NOT NULL,
    "canManageUsers" BOOLEAN NOT NULL DEFAULT false,
    "canManageOffices" BOOLEAN NOT NULL DEFAULT false,
    "canManageEquipmentTypes" BOOLEAN NOT NULL DEFAULT false,
    "canManageBackups" BOOLEAN NOT NULL DEFAULT false,
    "permissionOverrides" JSONB,
    "notificationSettings" TEXT,
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "lastLoginAt" TIMESTAMP(3),
    "passwordChangedAt" TIMESTAMP(3),
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "mfaSecret" TEXT,
    "mfaEnabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "hasFullAccess" BOOLEAN NOT NULL DEFAULT false,
    "permissions" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offices" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT,
    "address" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "geocodedAddress" TEXT,
    "addressPlaceId" TEXT,
    "officeManager" TEXT,
    "contactNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "offices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT,
    "ownerEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "presentation_feature_images" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "imageUrl" TEXT,
    "caption" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "presentation_feature_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_offices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "officeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_offices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "officeId" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "requestTicket" TEXT,
    "offboardingTicket" TEXT,
    "remoteWork" TEXT,
    "entity" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "assignmentType" TEXT NOT NULL DEFAULT 'EMPLOYEE',
    "requiresSerialNumber" BOOLEAN NOT NULL DEFAULT false,
    "requiresImei" BOOLEAN NOT NULL DEFAULT false,
    "iconType" TEXT NOT NULL DEFAULT 'POOL',
    "iconKey" TEXT,
    "iconSvg" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_types" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "categoryId" TEXT,
    "isCustom" BOOLEAN NOT NULL DEFAULT false,
    "defaultCpu" TEXT,
    "defaultRam" TEXT,
    "defaultStorage" TEXT,
    "defaultGpu" TEXT,
    "imagePath" TEXT,
    "imageFileName" TEXT,
    "imageMimeType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "officeId" TEXT,

    CONSTRAINT "equipment_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_template_items" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "equipmentTypeId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "equipment_template_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment" (
    "id" TEXT NOT NULL,
    "equipmentTypeId" TEXT NOT NULL,
    "assetTag" TEXT,
    "publicQrToken" TEXT,
    "serialNumber" TEXT,
    "imei" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_STOCK',
    "lifecycleStage" TEXT NOT NULL DEFAULT 'READY',
    "lifecycleStartDate" TIMESTAMP(3),
    "supplier" TEXT,
    "purchaseCost" DECIMAL(12,2),
    "currency" TEXT,
    "purchaseOrder" TEXT,
    "warrantyStartDate" TIMESTAMP(3),
    "warrantyEndDate" TIMESTAMP(3),
    "contractReference" TEXT,
    "cpu" TEXT,
    "ram" TEXT,
    "storage" TEXT,
    "gpu" TEXT,
    "customCpu" TEXT,
    "customRam" TEXT,
    "customStorage" TEXT,
    "customGpu" TEXT,
    "officeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_assignments" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "assignedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purchaseTicket" TEXT,
    "requestTicket" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_equipment_assignments" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "officeId" TEXT NOT NULL,
    "assignedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purchaseTicket" TEXT,
    "requestTicket" TEXT,
    "notes" TEXT,
    "assignedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "office_equipment_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_invoices" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "mimeType" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_transfers" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "fromEmployeeId" TEXT NOT NULL,
    "toEmployeeId" TEXT NOT NULL,
    "transferDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "details" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_notes" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_documents" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "mimeType" TEXT NOT NULL,
    "documentType" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_notes" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_status_history" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "reason" TEXT,
    "changedBy" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_lifecycle_alerts" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "alertType" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_lifecycle_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_specs" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_specs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "config" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_mapping_profiles" (
    "id" TEXT NOT NULL,
    "importType" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mappings" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "import_mapping_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" TEXT NOT NULL,
    "importType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREVIEW',
    "summary" TEXT NOT NULL,
    "mapping" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_sync_jobs" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'PREVIEW',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "mapping" TEXT,
    "summary" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_sync_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_sync_logs" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'INFO',
    "message" TEXT NOT NULL,
    "details" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_sync_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "label_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "config" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "label_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_accessories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "categoryId" TEXT,
    "assetTag" TEXT,
    "serialNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_STOCK',
    "officeId" TEXT NOT NULL,
    "imagePath" TEXT,
    "imageFileName" TEXT,
    "imageMimeType" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_accessories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accessory_categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "iconType" TEXT NOT NULL DEFAULT 'POOL',
    "iconKey" TEXT,
    "iconSvg" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accessory_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accessory_assignments" (
    "id" TEXT NOT NULL,
    "accessoryId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "returnedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accessory_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_consumables" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "categoryId" TEXT,
    "assetTag" TEXT,
    "officeId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "minimumStock" INTEGER NOT NULL DEFAULT 0,
    "unit" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_consumables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consumable_categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "iconType" TEXT NOT NULL DEFAULT 'POOL',
    "iconKey" TEXT,
    "iconSvg" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consumable_transactions" (
    "id" TEXT NOT NULL,
    "consumableId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consumable_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_components" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "componentType" TEXT NOT NULL,
    "categoryId" TEXT,
    "assetTag" TEXT,
    "serialNumber" TEXT,
    "specs" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_STOCK',
    "officeId" TEXT NOT NULL,
    "installedEquipmentId" TEXT,
    "installedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "component_categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "iconType" TEXT NOT NULL DEFAULT 'POOL',
    "iconKey" TEXT,
    "iconSvg" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "component_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_records" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "provider" TEXT,
    "issue" TEXT NOT NULL,
    "rmaTicket" TEXT,
    "dateSent" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedReturn" TIMESTAMP(3),
    "returnedAt" TIMESTAMP(3),
    "cost" DECIMAL(12,2),
    "currency" TEXT,
    "resolution" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_attachments" (
    "id" TEXT NOT NULL,
    "maintenanceRecordId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileType" TEXT,
    "notes" TEXT,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_field_settings" (
    "id" TEXT NOT NULL,
    "workflowKey" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "helperText" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_field_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "iconType" TEXT NOT NULL DEFAULT 'POOL',
    "iconKey" TEXT,
    "iconSvg" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "license_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_products" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "license_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "licenses" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "productId" TEXT,
    "licenseType" TEXT NOT NULL DEFAULT 'KEY',
    "period" TEXT NOT NULL DEFAULT 'PERMANENT',
    "startDate" TIMESTAMP(3),
    "licenseKey" TEXT,
    "purchaseDate" TIMESTAMP(3),
    "expirationDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_assignments" (
    "id" TEXT NOT NULL,
    "licenseId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestTicket" TEXT,
    "notes" TEXT,

    CONSTRAINT "license_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_license_category_permissions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_license_category_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "networking_equipment_types" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "networking_equipment_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "networking_equipment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "officeId" TEXT NOT NULL,
    "ipAddress" TEXT,
    "macAddress" TEXT,
    "model" TEXT,
    "serialNumber" TEXT,
    "room" TEXT,
    "rack" TEXT,
    "port" TEXT,
    "positionX" DOUBLE PRECISION,
    "positionY" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "networking_equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "networking_connections" (
    "id" TEXT NOT NULL,
    "fromEquipmentId" TEXT NOT NULL,
    "toEquipmentId" TEXT NOT NULL,
    "connectionType" TEXT NOT NULL,
    "fromPort" TEXT,
    "toPort" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "networking_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_networking_permissions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "officeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_networking_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "actorUserId" TEXT,
    "actorName" TEXT,
    "dedupeKey" TEXT,
    "metadata" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scheduledFor" TIMESTAMP(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_tracking" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_tracking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kanban_items" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "itemType" TEXT NOT NULL DEFAULT 'NOTE',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'TODO',
    "position" INTEGER NOT NULL DEFAULT 0,
    "ownerId" TEXT,
    "createdById" TEXT NOT NULL,
    "assigneeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kanban_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_username_idx" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_roleId_idx" ON "users"("roleId");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "offices_name_key" ON "offices"("name");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "presentation_feature_images_key_key" ON "presentation_feature_images"("key");

-- CreateIndex
CREATE UNIQUE INDEX "user_offices_userId_officeId_key" ON "user_offices"("userId", "officeId");

-- CreateIndex
CREATE INDEX "employees_officeId_idx" ON "employees"("officeId");

-- CreateIndex
CREATE INDEX "employees_name_idx" ON "employees"("name");

-- CreateIndex
CREATE INDEX "employees_requestTicket_idx" ON "employees"("requestTicket");

-- CreateIndex
CREATE INDEX "employees_startDate_idx" ON "employees"("startDate");

-- CreateIndex
CREATE INDEX "employees_endDate_idx" ON "employees"("endDate");

-- CreateIndex
CREATE INDEX "employees_createdAt_idx" ON "employees"("createdAt");

-- CreateIndex
CREATE INDEX "employees_officeId_name_idx" ON "employees"("officeId", "name");

-- CreateIndex
CREATE INDEX "employees_name_startDate_idx" ON "employees"("name", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_categories_name_key" ON "equipment_categories"("name");

-- CreateIndex
CREATE INDEX "equipment_types_categoryId_idx" ON "equipment_types"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_assetTag_key" ON "equipment"("assetTag");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_publicQrToken_key" ON "equipment"("publicQrToken");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_serialNumber_key" ON "equipment"("serialNumber");

-- CreateIndex
CREATE INDEX "equipment_officeId_idx" ON "equipment"("officeId");

-- CreateIndex
CREATE INDEX "equipment_status_idx" ON "equipment"("status");

-- CreateIndex
CREATE INDEX "equipment_assetTag_idx" ON "equipment"("assetTag");

-- CreateIndex
CREATE INDEX "equipment_publicQrToken_idx" ON "equipment"("publicQrToken");

-- CreateIndex
CREATE INDEX "equipment_lifecycleStage_idx" ON "equipment"("lifecycleStage");

-- CreateIndex
CREATE INDEX "equipment_equipmentTypeId_idx" ON "equipment"("equipmentTypeId");

-- CreateIndex
CREATE INDEX "equipment_serialNumber_idx" ON "equipment"("serialNumber");

-- CreateIndex
CREATE INDEX "equipment_createdAt_idx" ON "equipment"("createdAt");

-- CreateIndex
CREATE INDEX "equipment_officeId_status_idx" ON "equipment"("officeId", "status");

-- CreateIndex
CREATE INDEX "equipment_officeId_equipmentTypeId_idx" ON "equipment"("officeId", "equipmentTypeId");

-- CreateIndex
CREATE INDEX "equipment_status_createdAt_idx" ON "equipment"("status", "createdAt");

-- CreateIndex
CREATE INDEX "equipment_imei_idx" ON "equipment"("imei");

-- CreateIndex
CREATE INDEX "equipment_assignments_equipmentId_idx" ON "equipment_assignments"("equipmentId");

-- CreateIndex
CREATE INDEX "equipment_assignments_employeeId_idx" ON "equipment_assignments"("employeeId");

-- CreateIndex
CREATE INDEX "equipment_assignments_purchaseTicket_idx" ON "equipment_assignments"("purchaseTicket");

-- CreateIndex
CREATE INDEX "equipment_assignments_requestTicket_idx" ON "equipment_assignments"("requestTicket");

-- CreateIndex
CREATE INDEX "equipment_assignments_assignedDate_idx" ON "equipment_assignments"("assignedDate");

-- CreateIndex
CREATE UNIQUE INDEX "office_equipment_assignments_equipmentId_key" ON "office_equipment_assignments"("equipmentId");

-- CreateIndex
CREATE INDEX "office_equipment_assignments_equipmentId_idx" ON "office_equipment_assignments"("equipmentId");

-- CreateIndex
CREATE INDEX "office_equipment_assignments_officeId_idx" ON "office_equipment_assignments"("officeId");

-- CreateIndex
CREATE INDEX "office_equipment_assignments_assignedBy_idx" ON "office_equipment_assignments"("assignedBy");

-- CreateIndex
CREATE INDEX "office_equipment_assignments_purchaseTicket_idx" ON "office_equipment_assignments"("purchaseTicket");

-- CreateIndex
CREATE INDEX "office_equipment_assignments_requestTicket_idx" ON "office_equipment_assignments"("requestTicket");

-- CreateIndex
CREATE INDEX "office_equipment_assignments_assignedDate_idx" ON "office_equipment_assignments"("assignedDate");

-- CreateIndex
CREATE INDEX "equipment_invoices_equipmentId_idx" ON "equipment_invoices"("equipmentId");

-- CreateIndex
CREATE INDEX "equipment_invoices_uploadedBy_idx" ON "equipment_invoices"("uploadedBy");

-- CreateIndex
CREATE INDEX "equipment_transfers_equipmentId_idx" ON "equipment_transfers"("equipmentId");

-- CreateIndex
CREATE INDEX "equipment_transfers_fromEmployeeId_idx" ON "equipment_transfers"("fromEmployeeId");

-- CreateIndex
CREATE INDEX "equipment_transfers_toEmployeeId_idx" ON "equipment_transfers"("toEmployeeId");

-- CreateIndex
CREATE INDEX "equipment_transfers_transferDate_idx" ON "equipment_transfers"("transferDate");

-- CreateIndex
CREATE INDEX "audit_logs_userId_idx" ON "audit_logs"("userId");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs"("entity");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entityId_idx" ON "audit_logs"("entityId");

-- CreateIndex
CREATE INDEX "audit_logs_userId_createdAt_idx" ON "audit_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entityId_createdAt_idx" ON "audit_logs"("entity", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entity_action_createdAt_idx" ON "audit_logs"("entity", "action", "createdAt");

-- CreateIndex
CREATE INDEX "employee_notes_employeeId_idx" ON "employee_notes"("employeeId");

-- CreateIndex
CREATE INDEX "employee_notes_userId_idx" ON "employee_notes"("userId");

-- CreateIndex
CREATE INDEX "employee_documents_employeeId_idx" ON "employee_documents"("employeeId");

-- CreateIndex
CREATE INDEX "employee_documents_uploadedBy_idx" ON "employee_documents"("uploadedBy");

-- CreateIndex
CREATE INDEX "employee_documents_documentType_idx" ON "employee_documents"("documentType");

-- CreateIndex
CREATE INDEX "equipment_notes_equipmentId_idx" ON "equipment_notes"("equipmentId");

-- CreateIndex
CREATE INDEX "equipment_notes_userId_idx" ON "equipment_notes"("userId");

-- CreateIndex
CREATE INDEX "equipment_status_history_equipmentId_idx" ON "equipment_status_history"("equipmentId");

-- CreateIndex
CREATE INDEX "equipment_status_history_changedBy_idx" ON "equipment_status_history"("changedBy");

-- CreateIndex
CREATE INDEX "equipment_status_history_changedAt_idx" ON "equipment_status_history"("changedAt");

-- CreateIndex
CREATE INDEX "equipment_lifecycle_alerts_equipmentId_idx" ON "equipment_lifecycle_alerts"("equipmentId");

-- CreateIndex
CREATE INDEX "equipment_lifecycle_alerts_sentAt_idx" ON "equipment_lifecycle_alerts"("sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_lifecycle_alerts_equipmentId_alertType_key" ON "equipment_lifecycle_alerts"("equipmentId", "alertType");

-- CreateIndex
CREATE INDEX "equipment_specs_type_order_idx" ON "equipment_specs"("type", "order");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_specs_type_value_key" ON "equipment_specs"("type", "value");

-- CreateIndex
CREATE UNIQUE INDEX "integrations_name_key" ON "integrations"("name");

-- CreateIndex
CREATE INDEX "import_mapping_profiles_importType_idx" ON "import_mapping_profiles"("importType");

-- CreateIndex
CREATE UNIQUE INDEX "import_mapping_profiles_importType_name_key" ON "import_mapping_profiles"("importType", "name");

-- CreateIndex
CREATE INDEX "import_jobs_importType_idx" ON "import_jobs"("importType");

-- CreateIndex
CREATE INDEX "import_jobs_status_idx" ON "import_jobs"("status");

-- CreateIndex
CREATE INDEX "import_jobs_createdAt_idx" ON "import_jobs"("createdAt");

-- CreateIndex
CREATE INDEX "integration_sync_jobs_provider_idx" ON "integration_sync_jobs"("provider");

-- CreateIndex
CREATE INDEX "integration_sync_jobs_status_idx" ON "integration_sync_jobs"("status");

-- CreateIndex
CREATE INDEX "integration_sync_jobs_createdAt_idx" ON "integration_sync_jobs"("createdAt");

-- CreateIndex
CREATE INDEX "integration_sync_logs_jobId_idx" ON "integration_sync_logs"("jobId");

-- CreateIndex
CREATE INDEX "integration_sync_logs_level_idx" ON "integration_sync_logs"("level");

-- CreateIndex
CREATE UNIQUE INDEX "label_templates_name_key" ON "label_templates"("name");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_accessories_assetTag_key" ON "inventory_accessories"("assetTag");

-- CreateIndex
CREATE INDEX "inventory_accessories_officeId_idx" ON "inventory_accessories"("officeId");

-- CreateIndex
CREATE INDEX "inventory_accessories_categoryId_idx" ON "inventory_accessories"("categoryId");

-- CreateIndex
CREATE INDEX "inventory_accessories_status_idx" ON "inventory_accessories"("status");

-- CreateIndex
CREATE INDEX "inventory_accessories_assetTag_idx" ON "inventory_accessories"("assetTag");

-- CreateIndex
CREATE INDEX "inventory_accessories_serialNumber_idx" ON "inventory_accessories"("serialNumber");

-- CreateIndex
CREATE UNIQUE INDEX "accessory_categories_name_key" ON "accessory_categories"("name");

-- CreateIndex
CREATE INDEX "accessory_assignments_accessoryId_idx" ON "accessory_assignments"("accessoryId");

-- CreateIndex
CREATE INDEX "accessory_assignments_employeeId_idx" ON "accessory_assignments"("employeeId");

-- CreateIndex
CREATE INDEX "accessory_assignments_returnedAt_idx" ON "accessory_assignments"("returnedAt");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_consumables_assetTag_key" ON "inventory_consumables"("assetTag");

-- CreateIndex
CREATE INDEX "inventory_consumables_officeId_idx" ON "inventory_consumables"("officeId");

-- CreateIndex
CREATE INDEX "inventory_consumables_categoryId_idx" ON "inventory_consumables"("categoryId");

-- CreateIndex
CREATE INDEX "inventory_consumables_assetTag_idx" ON "inventory_consumables"("assetTag");

-- CreateIndex
CREATE INDEX "inventory_consumables_quantity_idx" ON "inventory_consumables"("quantity");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_consumables_name_officeId_key" ON "inventory_consumables"("name", "officeId");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_categories_name_key" ON "consumable_categories"("name");

-- CreateIndex
CREATE INDEX "consumable_transactions_consumableId_idx" ON "consumable_transactions"("consumableId");

-- CreateIndex
CREATE INDEX "consumable_transactions_action_idx" ON "consumable_transactions"("action");

-- CreateIndex
CREATE INDEX "consumable_transactions_createdAt_idx" ON "consumable_transactions"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_components_assetTag_key" ON "inventory_components"("assetTag");

-- CreateIndex
CREATE INDEX "inventory_components_officeId_idx" ON "inventory_components"("officeId");

-- CreateIndex
CREATE INDEX "inventory_components_categoryId_idx" ON "inventory_components"("categoryId");

-- CreateIndex
CREATE INDEX "inventory_components_componentType_idx" ON "inventory_components"("componentType");

-- CreateIndex
CREATE INDEX "inventory_components_status_idx" ON "inventory_components"("status");

-- CreateIndex
CREATE INDEX "inventory_components_assetTag_idx" ON "inventory_components"("assetTag");

-- CreateIndex
CREATE INDEX "inventory_components_serialNumber_idx" ON "inventory_components"("serialNumber");

-- CreateIndex
CREATE INDEX "inventory_components_installedEquipmentId_idx" ON "inventory_components"("installedEquipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "component_categories_name_key" ON "component_categories"("name");

-- CreateIndex
CREATE INDEX "maintenance_records_equipmentId_idx" ON "maintenance_records"("equipmentId");

-- CreateIndex
CREATE INDEX "maintenance_records_status_idx" ON "maintenance_records"("status");

-- CreateIndex
CREATE INDEX "maintenance_records_dateSent_idx" ON "maintenance_records"("dateSent");

-- CreateIndex
CREATE INDEX "maintenance_attachments_maintenanceRecordId_idx" ON "maintenance_attachments"("maintenanceRecordId");

-- CreateIndex
CREATE INDEX "maintenance_attachments_uploadedBy_idx" ON "maintenance_attachments"("uploadedBy");

-- CreateIndex
CREATE INDEX "workflow_field_settings_workflowKey_idx" ON "workflow_field_settings"("workflowKey");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_field_settings_workflowKey_fieldKey_key" ON "workflow_field_settings"("workflowKey", "fieldKey");

-- CreateIndex
CREATE UNIQUE INDEX "license_categories_name_key" ON "license_categories"("name");

-- CreateIndex
CREATE INDEX "license_products_categoryId_idx" ON "license_products"("categoryId");

-- CreateIndex
CREATE INDEX "license_products_name_idx" ON "license_products"("name");

-- CreateIndex
CREATE UNIQUE INDEX "license_products_categoryId_name_key" ON "license_products"("categoryId", "name");

-- CreateIndex
CREATE INDEX "licenses_categoryId_idx" ON "licenses"("categoryId");

-- CreateIndex
CREATE INDEX "licenses_productId_idx" ON "licenses"("productId");

-- CreateIndex
CREATE INDEX "licenses_licenseType_idx" ON "licenses"("licenseType");

-- CreateIndex
CREATE INDEX "licenses_period_idx" ON "licenses"("period");

-- CreateIndex
CREATE INDEX "licenses_status_idx" ON "licenses"("status");

-- CreateIndex
CREATE INDEX "licenses_expirationDate_idx" ON "licenses"("expirationDate");

-- CreateIndex
CREATE INDEX "licenses_createdAt_idx" ON "licenses"("createdAt");

-- CreateIndex
CREATE INDEX "license_assignments_licenseId_idx" ON "license_assignments"("licenseId");

-- CreateIndex
CREATE INDEX "license_assignments_employeeId_idx" ON "license_assignments"("employeeId");

-- CreateIndex
CREATE INDEX "license_assignments_requestTicket_idx" ON "license_assignments"("requestTicket");

-- CreateIndex
CREATE INDEX "license_assignments_assignedAt_idx" ON "license_assignments"("assignedAt");

-- CreateIndex
CREATE UNIQUE INDEX "license_assignments_licenseId_employeeId_key" ON "license_assignments"("licenseId", "employeeId");

-- CreateIndex
CREATE INDEX "user_license_category_permissions_userId_idx" ON "user_license_category_permissions"("userId");

-- CreateIndex
CREATE INDEX "user_license_category_permissions_categoryId_idx" ON "user_license_category_permissions"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "user_license_category_permissions_userId_categoryId_key" ON "user_license_category_permissions"("userId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "networking_equipment_types_name_key" ON "networking_equipment_types"("name");

-- CreateIndex
CREATE INDEX "networking_equipment_officeId_idx" ON "networking_equipment"("officeId");

-- CreateIndex
CREATE INDEX "networking_equipment_typeId_idx" ON "networking_equipment"("typeId");

-- CreateIndex
CREATE INDEX "networking_equipment_status_idx" ON "networking_equipment"("status");

-- CreateIndex
CREATE INDEX "networking_connections_fromEquipmentId_idx" ON "networking_connections"("fromEquipmentId");

-- CreateIndex
CREATE INDEX "networking_connections_toEquipmentId_idx" ON "networking_connections"("toEquipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "networking_connections_fromEquipmentId_toEquipmentId_key" ON "networking_connections"("fromEquipmentId", "toEquipmentId");

-- CreateIndex
CREATE INDEX "user_networking_permissions_userId_idx" ON "user_networking_permissions"("userId");

-- CreateIndex
CREATE INDEX "user_networking_permissions_officeId_idx" ON "user_networking_permissions"("officeId");

-- CreateIndex
CREATE UNIQUE INDEX "user_networking_permissions_userId_officeId_key" ON "user_networking_permissions"("userId", "officeId");

-- CreateIndex
CREATE INDEX "notifications_userId_idx" ON "notifications"("userId");

-- CreateIndex
CREATE INDEX "notifications_isRead_idx" ON "notifications"("isRead");

-- CreateIndex
CREATE INDEX "notifications_createdAt_idx" ON "notifications"("createdAt");

-- CreateIndex
CREATE INDEX "notifications_type_idx" ON "notifications"("type");

-- CreateIndex
CREATE INDEX "notifications_scheduledFor_idx" ON "notifications"("scheduledFor");

-- CreateIndex
CREATE INDEX "notifications_actorUserId_idx" ON "notifications"("actorUserId");

-- CreateIndex
CREATE INDEX "notifications_dedupeKey_idx" ON "notifications"("dedupeKey");

-- CreateIndex
CREATE INDEX "employee_tracking_userId_idx" ON "employee_tracking"("userId");

-- CreateIndex
CREATE INDEX "employee_tracking_employeeId_idx" ON "employee_tracking"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_tracking_userId_employeeId_key" ON "employee_tracking"("userId", "employeeId");

-- CreateIndex
CREATE INDEX "kanban_items_scope_idx" ON "kanban_items"("scope");

-- CreateIndex
CREATE INDEX "kanban_items_ownerId_idx" ON "kanban_items"("ownerId");

-- CreateIndex
CREATE INDEX "kanban_items_createdById_idx" ON "kanban_items"("createdById");

-- CreateIndex
CREATE INDEX "kanban_items_assigneeId_idx" ON "kanban_items"("assigneeId");

-- CreateIndex
CREATE INDEX "kanban_items_scope_status_position_idx" ON "kanban_items"("scope", "status", "position");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_offices" ADD CONSTRAINT "user_offices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_offices" ADD CONSTRAINT "user_offices_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_types" ADD CONSTRAINT "equipment_types_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_types" ADD CONSTRAINT "equipment_types_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "equipment_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_template_items" ADD CONSTRAINT "equipment_template_items_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "equipment_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_template_items" ADD CONSTRAINT "equipment_template_items_equipmentTypeId_fkey" FOREIGN KEY ("equipmentTypeId") REFERENCES "equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_equipmentTypeId_fkey" FOREIGN KEY ("equipmentTypeId") REFERENCES "equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_assignments" ADD CONSTRAINT "equipment_assignments_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_assignments" ADD CONSTRAINT "equipment_assignments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_equipment_assignments" ADD CONSTRAINT "office_equipment_assignments_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_equipment_assignments" ADD CONSTRAINT "office_equipment_assignments_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_equipment_assignments" ADD CONSTRAINT "office_equipment_assignments_assignedBy_fkey" FOREIGN KEY ("assignedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_invoices" ADD CONSTRAINT "equipment_invoices_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_transfers" ADD CONSTRAINT "equipment_transfers_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_transfers" ADD CONSTRAINT "equipment_transfers_fromEmployeeId_fkey" FOREIGN KEY ("fromEmployeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_transfers" ADD CONSTRAINT "equipment_transfers_toEmployeeId_fkey" FOREIGN KEY ("toEmployeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_notes" ADD CONSTRAINT "employee_notes_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_notes" ADD CONSTRAINT "employee_notes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_notes" ADD CONSTRAINT "equipment_notes_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_notes" ADD CONSTRAINT "equipment_notes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_status_history" ADD CONSTRAINT "equipment_status_history_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_status_history" ADD CONSTRAINT "equipment_status_history_changedBy_fkey" FOREIGN KEY ("changedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_lifecycle_alerts" ADD CONSTRAINT "equipment_lifecycle_alerts_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_sync_logs" ADD CONSTRAINT "integration_sync_logs_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "integration_sync_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_accessories" ADD CONSTRAINT "inventory_accessories_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_accessories" ADD CONSTRAINT "inventory_accessories_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "accessory_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accessory_assignments" ADD CONSTRAINT "accessory_assignments_accessoryId_fkey" FOREIGN KEY ("accessoryId") REFERENCES "inventory_accessories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accessory_assignments" ADD CONSTRAINT "accessory_assignments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_consumables" ADD CONSTRAINT "inventory_consumables_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_consumables" ADD CONSTRAINT "inventory_consumables_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "consumable_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consumable_transactions" ADD CONSTRAINT "consumable_transactions_consumableId_fkey" FOREIGN KEY ("consumableId") REFERENCES "inventory_consumables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_components" ADD CONSTRAINT "inventory_components_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_components" ADD CONSTRAINT "inventory_components_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "component_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_components" ADD CONSTRAINT "inventory_components_installedEquipmentId_fkey" FOREIGN KEY ("installedEquipmentId") REFERENCES "equipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_attachments" ADD CONSTRAINT "maintenance_attachments_maintenanceRecordId_fkey" FOREIGN KEY ("maintenanceRecordId") REFERENCES "maintenance_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_products" ADD CONSTRAINT "license_products_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "license_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "license_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_productId_fkey" FOREIGN KEY ("productId") REFERENCES "license_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_assignments" ADD CONSTRAINT "license_assignments_licenseId_fkey" FOREIGN KEY ("licenseId") REFERENCES "licenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_assignments" ADD CONSTRAINT "license_assignments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_license_category_permissions" ADD CONSTRAINT "user_license_category_permissions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_license_category_permissions" ADD CONSTRAINT "user_license_category_permissions_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "license_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "networking_equipment" ADD CONSTRAINT "networking_equipment_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "networking_equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "networking_equipment" ADD CONSTRAINT "networking_equipment_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "networking_connections" ADD CONSTRAINT "networking_connections_fromEquipmentId_fkey" FOREIGN KEY ("fromEquipmentId") REFERENCES "networking_equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "networking_connections" ADD CONSTRAINT "networking_connections_toEquipmentId_fkey" FOREIGN KEY ("toEquipmentId") REFERENCES "networking_equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_networking_permissions" ADD CONSTRAINT "user_networking_permissions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_networking_permissions" ADD CONSTRAINT "user_networking_permissions_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "offices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_tracking" ADD CONSTRAINT "employee_tracking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_tracking" ADD CONSTRAINT "employee_tracking_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kanban_items" ADD CONSTRAINT "kanban_items_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kanban_items" ADD CONSTRAINT "kanban_items_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kanban_items" ADD CONSTRAINT "kanban_items_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
