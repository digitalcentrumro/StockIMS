ALTER TABLE "employees" ADD COLUMN "department" TEXT;

CREATE INDEX "employees_department_idx" ON "employees"("department");
