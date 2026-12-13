export const SEARCH_CONTRACTS = {
  global: {
    placeholder: 'Search employee name, job title, department, ticket, entity, office, inventory name/specs, asset tag, serial, IMEI, IP, or MAC…',
    fields: ['employee name', 'job title', 'department', 'ticket', 'entity', 'office', 'inventory name', 'specifications', 'asset tag', 'serial number', 'IMEI', 'IP address', 'MAC address'],
  },
  employees: {
    placeholder: 'Search employee name, job title, department, ticket, entity, or office…',
    fields: ['employee name', 'job title', 'department', 'request ticket', 'offboarding ticket', 'entity', 'office'],
  },
  equipment: {
    placeholder: 'Search product, asset tag, serial number, or IMEI…',
    fields: ['product', 'asset tag', 'serial number', 'IMEI'],
  },
  accessories: {
    placeholder: 'Search product, asset tag, serial number, or assignee…',
    fields: ['product', 'asset tag', 'serial number', 'assignee'],
  },
  components: {
    placeholder: 'Search name, category, asset tag, serial number, specifications, or equipment…',
    fields: ['name', 'category', 'asset tag', 'serial number', 'specifications', 'installed equipment'],
  },
  consumables: {
    placeholder: 'Search product, asset tag, category, or office…',
    fields: ['product', 'asset tag', 'category', 'office'],
  },
  inventoryChanges: {
    placeholder: 'Search item, identifier, employee, office, ticket, or changed by…',
    fields: ['item', 'asset tag', 'serial number', 'employee', 'office', 'ticket', 'changed by'],
  },
  auditLog: {
    placeholder: 'Search actor, action, entity, details, asset tag, serial number, or IMEI…',
    fields: ['actor', 'action', 'entity', 'details', 'asset tag', 'serial number', 'IMEI'],
  },
  history: {
    placeholder: 'Search item, identifier, employee, office, ticket, or engineer…',
    fields: ['item', 'asset tag', 'serial number', 'employee', 'office', 'ticket', 'engineer'],
  },
  licenses: {
    placeholder: 'Search license, product, category, key, assignee, or assigned by…',
    fields: ['license name', 'product', 'category', 'license key', 'assignee', 'assigned by'],
  },
  networking: {
    placeholder: 'Search asset tag, device, IP, MAC, model, or serial number…',
    fields: ['asset tag', 'device', 'IP address', 'MAC address', 'model', 'serial number'],
  },
  equipmentHistory: {
    placeholder: 'Search event description or changed by…',
    fields: ['event description', 'changed by'],
  },
  offices: {
    placeholder: 'Search offices by name…',
    fields: ['office name'],
  },
  activeEmployees: {
    placeholder: 'Search active employees by name, job title, department, ticket, entity, or office…',
    fields: ['employee name', 'job title', 'department', 'request ticket', 'offboarding ticket', 'entity', 'office'],
  },
} as const

export type SearchContractKey = keyof typeof SEARCH_CONTRACTS

export function searchPlaceholder(key: SearchContractKey) {
  return SEARCH_CONTRACTS[key].placeholder
}
