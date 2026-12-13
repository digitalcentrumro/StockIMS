"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query';
import { searchPlaceholder } from '@/lib/search-contracts';
import { Button } from "@/components/ui/button";
import { Pagination as SharedPagination } from '@/components/ui/page-patterns';
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DetailSidePanel } from "@/components/history/detail-side-panel";
import { FilterDropdown } from "@/components/ui/filter-dropdown";
import { SmartEmployeeLookup } from "@/components/ui/smart-employee-lookup";
import { LicenseKeyViewButton } from "@/components/history/equipment-identity-tooltip";
import { DetailPill } from "@/components/ui/detail-pill";
import { CategoryIcon } from "@/components/categories/category-icon";
import { CategoryIconPicker } from "@/components/categories/category-icon-picker";
import { useToast } from "@/components/providers/toast-context";
import { useCostSettings } from "@/lib/hooks/use-cost-settings";
import { useClientTime } from "@/lib/hooks/use-client-time";
import { DEFAULT_PAGE_SIZE } from "@/lib/ui-constants";
import {
  Key,
  PencilSimple,
  Plus,
  Trash,
  UserPlus,
  UserMinus,
} from "@phosphor-icons/react";

type Mode = "INFORMATIVE" | "DIGITAL";
interface Category {
  id: string;
  name: string;
  iconType?: string | null;
  iconKey?: string | null;
  iconSvg?: string | null;
}
interface Product {
  id: string;
  name: string;
  categoryId: string;
  imagePath?: string | null;
  category: Category;
  _count: { licenses: number };
}
interface Actor {
  id: string;
  name: string | null;
  username: string;
  deletedAt: string | null;
}
interface Assignment {
  id: string;
  employeeId: string;
  assignedAt: string;
  employee: { id: string; name: string };
  assignedBy: Actor | null;
}
interface License {
  id: string;
  name: string;
  categoryId: string;
  productId: string | null;
  licenseType: string;
  licenseKey: string | null;
  expirationDate: string | null;
  status: string;
  unitCost: number | null;
  category: Category;
  product: Product | null;
  assignedEmployees: Assignment[];
}
interface InventoryPayload {
  settings: { mode: Mode };
  categories: Category[];
  products: Product[];
  licenses: License[];
  pageInfo: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  facets: {
    assignees: Array<{ value: string; label: string }>;
    actors: Array<{ value: string; label: string }>;
  };
}

const emptyFilters = {
  search: "",
  license: "",
  category: "",
  type: "",
  status: "",
  assignedTo: "",
  assignedBy: "",
};
const EMPTY_CATEGORIES: Category[] = [];
const EMPTY_PRODUCTS: Product[] = [];
const EMPTY_LICENSES: License[] = [];
const EMPTY_OPTIONS: Array<{ value: string; label: string }> = [];
const LICENSE_STATUS_LABELS: Record<string, string> = {
  ASSIGNED: "Assigned",
  IN_STOCK: "In Stock",
  EXPIRED: "Expired",
};
const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "2-digit", timeZone: "UTC" });
async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Request failed");
  return payload;
}
const actorName = (actor: Actor | null) =>
  actor
    ? `${actor.name || actor.username}${actor.deletedAt ? " (Deleted)" : ""}`
    : "System";
const productName = (license: License) => license.product?.name || license.name;
const digitalStatus = (license: License, currentTime: number | null) =>
  currentTime !== null &&
  license.expirationDate &&
  new Date(license.expirationDate).getTime() < currentTime
    ? "EXPIRED"
    : license.assignedEmployees.length
      ? "ASSIGNED"
      : "IN_STOCK";
const dateLabel = (value: string | null) => value ? DATE_FORMATTER.format(new Date(value)) : "-";

// react-doctor-disable-next-line react-doctor/no-giant-component -- License mode orchestration intentionally keeps filters, mutations, and panel state together so informative and digital workflows refresh atomically.
export function LicenseInventoryModule() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const costSettings = useCostSettings();
  const currentTime = useClientTime();
  const [filters, setFilters] = useState(emptyFilters);
  const [currentPage, setCurrentPage] = useState(1);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState({ id: "", name: "", iconType: "POOL", iconKey: "", iconSvg: "" });
  const [productForm, setProductForm] = useState({
    id: "",
    name: "",
    categoryId: "",
    image: null as File | null,
  });
  const [recordForm, setRecordForm] = useState({
    id: "",
    productId: "",
    licenseType: "KEY",
    licenseKey: "",
    expirationDate: "",
    unitCost: "",
  });
  const [assignForm, setAssignForm] = useState({
    licenseId: "",
    employeeId: "",
  });
  const deferredSearch = useDeferredValue(filters.search);
  const licenseInventoryQueryKey = ["license-inventory", currentPage, deferredSearch, filters.license, filters.category, filters.type, filters.status, filters.assignedTo, filters.assignedBy] as const;
  const { data, isLoading, isFetching, isPlaceholderData } = useQuery<InventoryPayload>({
    queryKey: licenseInventoryQueryKey,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        page: String(currentPage),
        pageSize: String(DEFAULT_PAGE_SIZE),
      });
      if (deferredSearch.trim()) params.set("search", deferredSearch.trim());
      if (filters.license) params.set("product", filters.license);
      if (filters.category) params.set("category", filters.category);
      if (filters.type) params.set("type", filters.type);
      if (filters.status) params.set("status", filters.status);
      if (filters.assignedTo) params.set("assignedTo", filters.assignedTo);
      if (filters.assignedBy) params.set("assignedBy", filters.assignedBy);
      const response = await fetch(`/api/licenses/inventory?${params}`, { signal });
      if (!response.ok) throw new Error("Failed to load licenses");
      return response.json();
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      licenseInventoryQueryKey,
      1,
    ),
  });
  const mode = data?.settings.mode || "DIGITAL";
  const categories = data?.categories || EMPTY_CATEGORIES;
  const products = data?.products || EMPTY_PRODUCTS;
  const licenses = data?.licenses || EMPTY_LICENSES;
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["license-inventory"] }),
      queryClient.invalidateQueries({ queryKey: ["licenses"] }),
      queryClient.invalidateQueries({
        queryKey: ["license-inventory-settings"],
      }),
    ]);
  };
  const options = useMemo(
    () => ({
      licenses: products.map((item) => ({ value: item.id, label: item.name })),
      categories: categories.map((item) => ({
        value: item.id,
        label: item.name,
      })),
      employees: data?.facets.assignees || EMPTY_OPTIONS,
      actors: data?.facets.actors || EMPTY_OPTIONS,
    }),
    [categories, data?.facets, products],
  );
  const rows = useMemo(() => {
    return mode === "INFORMATIVE"
      ? licenses.flatMap((license) => license.assignedEmployees.map((assignment) => ({ license, assignment })))
      : licenses.map((license) => ({ license, assignment: license.assignedEmployees[0] || null }));
  }, [licenses, mode]);
  const totalPages = data?.pageInfo.totalPages || 1;
  const page = data?.pageInfo.page || currentPage;
  const totalItems = data?.pageInfo.totalItems || 0;
  const updateFilters = (next: Partial<typeof emptyFilters>) => {
    setFilters((current) => ({ ...current, ...next }));
    setCurrentPage(1);
  };
  const api = requestJson;
  const unassign = (license: License, assignment: Assignment) =>
    toast.showConfirm(
      `Unassign ${productName(license)} from ${assignment.employee.name}?`,
      async () => {
        try {
          await api(
            `/api/license-assignments?licenseId=${license.id}&employeeId=${assignment.employeeId}`,
            { method: "DELETE" },
          );
          await refresh();
          toast.showSuccess("License unassigned.");
        } catch (error) {
          toast.showError(
            error instanceof Error ? error.message : "Failed to unassign",
          );
        }
      },
    );
  const removeLicense = (license: License) =>
    toast.showConfirm(
      `Delete this ${productName(license)} record?`,
      async () => {
        try {
          await api(`/api/licenses/${license.id}`, { method: "DELETE" });
          await refresh();
          toast.showSuccess("License record deleted.");
        } catch (error) {
          toast.showError(
            error instanceof Error ? error.message : "Failed to delete",
          );
        }
      },
    );
  const saveCategory = async () => {
    try {
      await api(
        categoryForm.id
          ? `/api/license-categories/${categoryForm.id}`
          : "/api/license-categories",
        {
          method: categoryForm.id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: categoryForm.name, iconType: categoryForm.iconType, iconKey: categoryForm.iconKey || null, iconSvg: categoryForm.iconSvg || null }),
        },
      );
      setCategoryForm({ id: "", name: "", iconType: "POOL", iconKey: "", iconSvg: "" });
      await refresh();
      toast.showSuccess("Category saved.");
    } catch (error) {
      toast.showError(
        error instanceof Error ? error.message : "Failed to save category",
      );
    }
  };
  const saveProduct = async () => {
    try {
      let product: Product;
      if (productForm.id)
        product = await api(`/api/license-products/${productForm.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: productForm.name,
            categoryId: productForm.categoryId,
          }),
        });
      else
        product = await api("/api/license-products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: productForm.name,
            categoryId: productForm.categoryId,
          }),
        });
      if (productForm.image) {
        const formData = new FormData();
        formData.append("image", productForm.image);
        await api(`/api/license-products/${product.id}/image`, {
          method: "POST",
          body: formData,
        });
      }
      if (mode === "INFORMATIVE" && !productForm.id)
        await api("/api/licenses", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: product.name,
            categoryId: product.categoryId,
            status: "ACTIVE",
          }),
        });
      setProductForm({ id: "", name: "", categoryId: "", image: null });
      await refresh();
      toast.showSuccess("License saved.");
    } catch (error) {
      toast.showError(
        error instanceof Error ? error.message : "Failed to save license",
      );
    }
  };
  const saveRecord = async () => {
    try {
      const body = {
        productId: recordForm.productId,
        licenseType: recordForm.licenseType === "KEY" ? "KEY" : "SUBSCRIPTION",
        period: recordForm.expirationDate ? "CUSTOM" : "PERMANENT",
        licenseKey:
          recordForm.licenseType === "KEY" ? recordForm.licenseKey : null,
        quantity: 1,
        expirationDate: recordForm.expirationDate || null,
        status: "ACTIVE",
        unitCost: recordForm.unitCost ? Number(recordForm.unitCost) : null,
      };
      await api(
        recordForm.id ? `/api/licenses/${recordForm.id}` : "/api/licenses",
        {
          method: recordForm.id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      setRecordForm({
        id: "",
        productId: "",
        licenseType: "KEY",
        licenseKey: "",
        expirationDate: "",
        unitCost: "",
      });
      await refresh();
      if (recordForm.id) setLicensesOpen(false);
      toast.showSuccess("License record saved.");
    } catch (error) {
      toast.showError(
        error instanceof Error ? error.message : "Failed to save record",
      );
    }
  };
  const assign = async () => {
    try {
      await api("/api/license-assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(assignForm),
      });
      setAssignOpen(false);
      setAssignForm({ licenseId: "", employeeId: "" });
      await refresh();
      toast.showSuccess("License assigned.");
    } catch (error) {
      toast.showError(
        error instanceof Error ? error.message : "Failed to assign",
      );
    }
  };
  const openAssignment = (licenseId = "") => {
    setAssignForm({ licenseId, employeeId: "" });
    setAssignOpen(true);
  };
  const assignable =
    mode === "INFORMATIVE"
      ? Array.from(
          new Map(
            licenses.map((license) => [
              license.productId || license.name,
              license,
            ]),
          ).values(),
        )
      : licenses.filter(
          (license) => digitalStatus(license, currentTime) === "IN_STOCK",
        );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Key className="h-6 w-6" />
            <h1 className="text-2xl font-semibold">Licenses</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "INFORMATIVE"
              ? "Reusable license assignments without digital inventory details."
              : "Individual key and seat inventory with assignment and expiry tracking."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setCategoriesOpen(true)}>
            Manage Categories
          </Button>
          <Button variant="outline" onClick={() => setLicensesOpen(true)}>
            Manage Licenses
          </Button>
          <Button onClick={() => openAssignment()}>
            <Plus className="h-4 w-4" />
            Assign License
          </Button>
        </div>
      </div>
      <div
        className={`grid gap-3 rounded-lg border p-3 ${mode === "DIGITAL" ? "md:grid-cols-4 xl:grid-cols-7" : "md:grid-cols-3 xl:grid-cols-5"}`}
      >
        <div className="space-y-1">
          <Label>Search</Label>
          <Input
            value={filters.search}
            onChange={(event) => updateFilters({ search: event.target.value })}
            placeholder={searchPlaceholder('licenses')}
          />
        </div>
        <Filter
          label="License"
          value={filters.license}
          options={options.licenses}
          onChange={(license) => updateFilters({ license })}
        />
        <Filter
          label="Category"
          value={filters.category}
          options={options.categories}
          onChange={(category) => updateFilters({ category })}
        />
        {mode === "DIGITAL" ? (
          <>
            <Filter
              label="Type"
              value={filters.type}
              options={[
                { value: "KEY", label: "Key" },
                { value: "SEAT", label: "Seat" },
              ]}
              onChange={(type) => updateFilters({ type })}
            />
            <Filter
              label="Status"
              value={filters.status}
              options={[
                { value: "ASSIGNED", label: "Assigned" },
                { value: "IN_STOCK", label: "In Stock" },
                { value: "EXPIRED", label: "Expired" },
              ]}
              onChange={(status) => updateFilters({ status })}
            />
          </>
        ) : null}
        <Filter
          label="Assigned To"
          value={filters.assignedTo}
          options={options.employees}
          onChange={(assignedTo) => updateFilters({ assignedTo })}
        />
        <Filter
          label="Assigned By"
          value={filters.assignedBy}
          options={options.actors}
          onChange={(assignedBy) => updateFilters({ assignedBy })}
        />
      </div>
      {isLoading ? (
        <div className="p-8 text-center text-muted-foreground">
          Loading licenses...
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table className="min-w-[1040px]">
            <TableHeader>
              <TableRow>
                <TableHead>License</TableHead>
                <TableHead>Category</TableHead>
                {mode === "DIGITAL" ? (
                  <>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Expire Date</TableHead>
                    {costSettings.enabled ? (
                      <TableHead>Cost ({costSettings.currency})</TableHead>
                    ) : null}
                  </>
                ) : null}
                <TableHead>Assigned To</TableHead>
                <TableHead>Assigned By</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={
                      mode === "DIGITAL" ? (costSettings.enabled ? 9 : 8) : 5
                    }
                    className="py-10 text-center text-muted-foreground"
                  >
                    No license records match these filters.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map(({ license, assignment }) => (
                  <TableRow key={`${license.id}-${assignment?.id || "stock"}`}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {license.product?.imagePath ? (
                          <Image
                            src={`/api/license-products/${license.product.id}/image`}
                            alt=""
                            width={32}
                            height={32}
                            unoptimized
                            className="h-8 w-8 rounded object-contain"
                          />
                        ) : (
                          <CategoryIcon
                            icon={license.category}
                            fallbackName={license.category.name}
                            className="h-8 w-8"
                          />
                        )}
                        <span className="font-medium">
                          {productName(license)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell><div className="flex items-center gap-2"><CategoryIcon icon={license.category} fallbackName={license.category.name} className="h-7 w-7" /><span>{license.category.name}</span></div></TableCell>
                    {mode === "DIGITAL" ? (
                      <>
                        <TableCell>
                          {license.licenseType === "KEY" ? (
                            <LicenseKeyViewButton value={license.licenseKey} />
                          ) : (
                            "Seat"
                          )}
                        </TableCell>
                        <TableCell>
                          <Status value={digitalStatus(license, currentTime)} />
                        </TableCell>
                        <TableCell>
                          {dateLabel(license.expirationDate)}
                        </TableCell>
                        {costSettings.enabled ? (
                          <TableCell>
                            {license.unitCost == null
                              ? "-"
                              : `${license.unitCost.toLocaleString()} ${costSettings.currency}`}
                          </TableCell>
                        ) : null}
                      </>
                    ) : null}
                    <TableCell>{assignment ? <Link href={`/employees?selected=${encodeURIComponent(assignment.employee.id)}`} className="font-medium hover:text-primary hover:underline">{assignment.employee.name}</Link> : "-"}</TableCell>
                    <TableCell>
                      {assignment?.assignedBy ? <Link href={`/profile?userId=${encodeURIComponent(assignment.assignedBy.id)}`} className="font-medium hover:text-primary hover:underline">{actorName(assignment.assignedBy)}</Link> : "System"}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {mode === "DIGITAL" ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Edit"
                            aria-label={`Edit ${productName(license)}`}
                            onClick={() => {
                              setRecordForm({
                                id: license.id,
                                productId: license.productId || "",
                                licenseType:
                                  license.licenseType === "KEY"
                                    ? "KEY"
                                    : "SEAT",
                                licenseKey: license.licenseKey || "",
                                expirationDate:
                                  license.expirationDate?.slice(0, 10) || "",
                                unitCost:
                                  license.unitCost == null
                                    ? ""
                                    : String(license.unitCost),
                              });
                              setLicensesOpen(true);
                            }}
                          >
                            <PencilSimple className="h-4 w-4" />
                          </Button>
                        ) : null}
                        {assignment ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Unassign"
                            aria-label={`Unassign ${productName(license)}`}
                            onClick={() => unassign(license, assignment)}
                          >
                            <UserMinus className="h-4 w-4" />
                          </Button>
                        ) : null}
                        {mode === "DIGITAL" && !assignment && digitalStatus(license, currentTime) === "IN_STOCK" ? (
                          <Button variant="ghost" size="icon" title="Assign" aria-label={`Assign ${productName(license)}`} onClick={() => openAssignment(license.id)}><UserPlus className="h-4 w-4" /></Button>
                        ) : null}
                        {mode === "DIGITAL" && !assignment ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive"
                            title="Delete"
                            aria-label={`Delete ${productName(license)}`}
                            onClick={() => removeLicense(license)}
                          >
                            <Trash className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
      {!isLoading ? <SharedPagination page={page} pageCount={totalPages} pageSize={DEFAULT_PAGE_SIZE} totalItems={totalItems} itemLabel="licenses" onPageChange={setCurrentPage} disabled={isFetching && isPlaceholderData} /> : null}
      <CategoryPanel
        open={categoriesOpen}
        setOpen={setCategoriesOpen}
        categories={categories}
        form={categoryForm}
        setForm={setCategoryForm}
        save={saveCategory}
        api={api}
        refresh={refresh}
        toast={toast}
      />
      <LicensePanel
        key={`${licensesOpen ? 'open' : 'closed'}:${recordForm.id || 'new-record'}:${productForm.id || 'new-product'}`}
        open={licensesOpen}
        setOpen={(open: boolean) => {
          setLicensesOpen(open);
          if (!open) {
            setProductForm({ id: "", name: "", categoryId: "", image: null });
            setRecordForm({ id: "", productId: "", licenseType: "KEY", licenseKey: "", expirationDate: "", unitCost: "" });
          }
        }}
        mode={mode}
        products={products}
        categories={categories}
        productForm={productForm}
        setProductForm={setProductForm}
        recordForm={recordForm}
        setRecordForm={setRecordForm}
        saveProduct={saveProduct}
        saveRecord={saveRecord}
        api={api}
        refresh={refresh}
        toast={toast}
        currency={costSettings.currency}
      />
      <DetailSidePanel open={assignOpen} onOpenChange={setAssignOpen} title="Assign License" description="Select an available license and an active employee." size="compact">
        <div className="space-y-4">
          <Filter
            label="License"
            value={assignForm.licenseId}
            options={assignable.map((license) => ({
              value: license.id,
              label: `${productName(license)}${mode === "DIGITAL" ? ` · ${license.licenseType === "KEY" ? "Key" : "Seat"} · ${digitalStatus(license, currentTime).replaceAll("_", " ")}` : ""}`,
            }))}
            onChange={(licenseId) =>
              setAssignForm({ ...assignForm, licenseId })
            }
            includeAll={false}
          />
          <div className="space-y-2">
            <Label>Employee</Label>
            <SmartEmployeeLookup
              value={assignForm.employeeId}
              onChange={(employeeId) => setAssignForm({ ...assignForm, employeeId })}
              context="assign-license"
              placeholder="Select or search active employees…"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={assign}
              disabled={!assignForm.licenseId || !assignForm.employeeId}
            >
              Assign
            </Button>
          </div>
        </div>
      </DetailSidePanel>
    </div>
  );
}

function Filter({
  label,
  value,
  options,
  onChange,
  includeAll = true,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  includeAll?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <FilterDropdown
        ariaLabel={label}
        value={value}
        onChange={onChange}
        options={
          includeAll
            ? [{ value: "", label: `All ${label.toLowerCase()}` }, ...options]
            : [
                { value: "", label: `Select ${label.toLowerCase()}` },
                ...options,
              ]
        }
      />
    </div>
  );
}

function Status({ value }: { value: string }) {
  const label = LICENSE_STATUS_LABELS[value] || value.replaceAll("_", " ");

  return (
    <DetailPill
      variant={
        value === "EXPIRED"
          ? "danger"
          : value === "ASSIGNED"
            ? "info"
            : "success"
      }
    >
      {label}
    </DetailPill>
  );
}

function CategoryPanel({
  open,
  setOpen,
  categories,
  form,
  setForm,
  save,
  api,
  refresh,
  toast,
}: any) {
  return (
    <DetailSidePanel
      open={open}
      onOpenChange={setOpen}
      title="Manage Categories"
      description="Create, edit, or remove license categories."
      size="standard"
    >
      <div className="space-y-4">
        <div className="space-y-3 rounded-lg border p-4">
          <div className="flex flex-col gap-2 sm:flex-row"><Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Category name" /><Button onClick={save} disabled={!form.name.trim()}>{form.id ? "Save" : "Create"}</Button></div>
          <CategoryIconPicker value={{ iconType: form.iconType === "CUSTOM_SVG" ? "CUSTOM_SVG" : "POOL", iconKey: form.iconKey || "key", iconSvg: form.iconSvg || "" }} onChange={(icon) => setForm({ ...form, ...icon })} />
        </div>
        <div className="divide-y rounded-lg border">
          {categories.map((category: Category) => (
            <div key={category.id} className="flex items-center gap-3 p-3">
              <CategoryIcon
                icon={category}
                fallbackName={category.name}
                className="h-8 w-8"
              />
              <span className="flex-1 font-medium">{category.name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Edit ${category.name}`}
                onClick={() =>
                  setForm({ id: category.id, name: category.name, iconType: category.iconType || "POOL", iconKey: category.iconKey || "", iconSvg: category.iconSvg || "" })
                }
              >
                <PencilSimple className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-destructive"
                aria-label={`Delete ${category.name}`}
                onClick={() =>
                  toast.showConfirm(`Delete ${category.name}?`, async () => {
                    try {
                      await api(`/api/license-categories/${category.id}`, {
                        method: "DELETE",
                      });
                      await refresh();
                    } catch (error) {
                      toast.showError(
                        error instanceof Error
                          ? error.message
                          : "Cannot delete category",
                      );
                    }
                  })
                }
              >
                <Trash className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      </div>
    </DetailSidePanel>
  );
}

function LicensePanel({
  open,
  setOpen,
  mode,
  products,
  categories,
  productForm,
  setProductForm,
  recordForm,
  setRecordForm,
  saveProduct,
  saveRecord,
  api,
  refresh,
  toast,
  currency,
}: any) {
  const [newCategory, setNewCategory] = useState("");
  const [section, setSection] = useState<"CREATE" | "RECORD">("CREATE");
  const createCategory = async () => {
    try {
      const category = await api("/api/license-categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newCategory }),
      });
      setProductForm({ ...productForm, categoryId: category.id });
      setNewCategory("");
      await refresh();
    } catch (error) {
      toast.showError(
        error instanceof Error ? error.message : "Failed to create category",
      );
    }
  };
  return (
    <DetailSidePanel
      open={open}
      onOpenChange={setOpen}
      title={recordForm.id ? "Edit License Record" : "Manage Licenses"}
      description={
        mode === "INFORMATIVE"
          ? "Manage reusable license definitions."
          : "Manage license definitions and individual key or seat records."
      }
      size="wide"
    >
      {recordForm.id ? null : mode === "DIGITAL" ? <div className="mb-4 inline-flex rounded-md border bg-muted/30 p-1"><Button type="button" size="sm" variant={section === "CREATE" ? "default" : "ghost"} onClick={() => setSection("CREATE")}>Create License</Button><Button type="button" size="sm" variant={section === "RECORD" ? "default" : "ghost"} onClick={() => setSection("RECORD")}>Add License Record</Button></div> : null}
      <div>
        {!recordForm.id && section === "CREATE" ? (
        <section className="space-y-3 rounded-lg border p-4">
          <h3 className="font-semibold">
            {productForm.id ? "Edit License" : "Create License"}
          </h3>
          <Input
            value={productForm.name}
            onChange={(event) =>
              setProductForm({ ...productForm, name: event.target.value })
            }
            placeholder="License name"
          />
          <Filter
            label="Category"
            value={productForm.categoryId}
            options={categories.map((item: Category) => ({
              value: item.id,
              label: item.name,
            }))}
            onChange={(categoryId) =>
              setProductForm({ ...productForm, categoryId })
            }
            includeAll={false}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={newCategory}
              onChange={(event) => setNewCategory(event.target.value)}
              placeholder="Or create a category"
            />
            <Button
              type="button"
              variant="outline"
              onClick={createCategory}
              disabled={!newCategory.trim()}
            >
              Create
            </Button>
          </div>
          <div>
            <Label>Image (optional)</Label>
            <Input
              type="file"
              accept="image/*"
              onChange={(event) =>
                setProductForm({
                  ...productForm,
                  image: event.target.files?.[0] || null,
                })
              }
            />
          </div>
          <Button
            onClick={saveProduct}
            disabled={!productForm.name || !productForm.categoryId}
          >
            Save License
          </Button>
        </section>
        ) : null}
        {mode === "DIGITAL" && (recordForm.id || section === "RECORD") ? (
          <section className="space-y-3 rounded-lg border p-4">
            <h3 className="font-semibold">
              {recordForm.id ? "Edit License Record" : "Add License Record"}
            </h3>
            <Filter
              label="License"
              value={recordForm.productId}
              options={products.map((item: Product) => ({
                value: item.id,
                label: item.name,
              }))}
              onChange={(productId) =>
                setRecordForm({ ...recordForm, productId })
              }
              includeAll={false}
            />
            <Select
              value={recordForm.licenseType}
              onChange={(event) =>
                setRecordForm({
                  ...recordForm,
                  licenseType: event.target.value,
                })
              }
            >
              <option value="KEY">Key</option>
              <option value="SEAT">Seat</option>
            </Select>
            {recordForm.licenseType === "KEY" ? (
              <Input
                value={recordForm.licenseKey}
                onChange={(event) =>
                  setRecordForm({
                    ...recordForm,
                    licenseKey: event.target.value,
                  })
                }
                placeholder="License key"
              />
            ) : null}
            <div>
              <Label>Expire date (optional)</Label>
              <DateInput
                aria-label="Expire date"
                value={recordForm.expirationDate}
                onChange={(expirationDate) =>
                  setRecordForm({
                    ...recordForm,
                    expirationDate,
                  })
                }
              />
            </div>
            <div>
              <Label>Cost ({currency}, optional)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={recordForm.unitCost}
                onChange={(event) =>
                  setRecordForm({ ...recordForm, unitCost: event.target.value })
                }
              />
            </div>
            <Button
              onClick={saveRecord}
              disabled={
                !recordForm.productId ||
                (recordForm.licenseType === "KEY" && !recordForm.licenseKey)
              }
            >
              Save Record
            </Button>
          </section>
        ) : null}
      </div>
      {recordForm.id ? null : <div className="mt-5 divide-y rounded-lg border">
        {products.map((product: Product) => (
          <div key={product.id} className="flex items-center gap-3 p-3">
            {product.imagePath ? (
              <Image
                src={`/api/license-products/${product.id}/image`}
                alt=""
                width={32}
                height={32}
                unoptimized
                className="h-8 w-8 object-contain"
              />
            ) : (
              <CategoryIcon
                icon={product.category}
                fallbackName={product.category.name}
                className="h-8 w-8"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-medium">{product.name}</div>
              <div className="text-xs text-muted-foreground">
                {product.category.name} · {product._count.licenses} records
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Edit ${product.name}`}
              onClick={() =>
                setProductForm({
                  id: product.id,
                  name: product.name,
                  categoryId: product.categoryId,
                  image: null,
                })
              }
            >
              <PencilSimple className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="text-destructive"
              aria-label={`Delete ${product.name}`}
              onClick={() =>
                toast.showConfirm(
                  `Archive or delete ${product.name}? Historical records will be retained.`,
                  async () => {
                    try {
                      await api(`/api/license-products/${product.id}`, {
                        method: "DELETE",
                      });
                      await refresh();
                    } catch (error) {
                      toast.showError(
                        error instanceof Error ? error.message : "Failed",
                      );
                    }
                  },
                )
              }
            >
              <Trash className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>}
    </DetailSidePanel>
  );
}
