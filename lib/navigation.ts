import {
  Briefcase,
  Users,
  Package,
  ArrowCounterClockwise,
  ArrowsLeftRight,
  UserPlus,
  UserMinus,
  FileText,
  ClockCounterClockwise,
  ClipboardText,
  Kanban,
  SquaresFour,
  ArrowRight,
  CheckSquare,
  TrendUp,
  Key,
  Network,
  PuzzlePiece,
  Drop,
  Cpu,
} from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import type { PermissionKey, PermissionMap } from './access-control'

export interface NavigationItem {
  id: string
  label: string
  href?: string
  icon: Icon
  children?: NavigationItem[]
  roles?: string[]
  badge?: number
  separator?: boolean // Add separator before this item
  permission?: PermissionKey
}

export const navigationItems: NavigationItem[] = [
  {
    id: 'quick-onboard',
    label: 'Onboard employee',
    icon: UserPlus,
    permission: 'onboarding.manage',
  },
  {
    id: 'quick-offboard',
    label: 'Offboard employee',
    icon: UserMinus,
    permission: 'offboarding.manage',
  },
  {
    id: 'transfers',
    label: 'Transfer equipment',
    icon: ArrowsLeftRight,
    permission: 'equipment.transfer',
  },
  {
    id: 'recover-equipment',
    label: 'Recover equipment',
    icon: ArrowCounterClockwise,
    permission: 'equipment.recover',
  },
  {
    id: 'dashboard',
    label: 'Dashboard',
    href: '/dashboard',
    icon: Briefcase,
    permission: 'dashboard.view',
    separator: true, // Separator after Quick actions
  },
  {
    id: 'employees',
    label: 'Employees',
    href: '/employees',
    icon: Users,
    permission: 'employees.view',
    children: [
      {
        id: 'onboards-history',
        label: 'Onboarding history',
        href: '/reports/onboards-history',
        icon: UserPlus,
        permission: 'reports.view',
      },
      {
        id: 'offboards-history',
        label: 'Offboarding history',
        href: '/reports/offboards-history',
        icon: UserMinus,
        permission: 'reports.view',
      },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    icon: SquaresFour,
    separator: true,
    children: [
      {
        id: 'equipment',
        label: 'Equipment',
        href: '/inventory/equipment',
        icon: Package,
        permission: 'equipment.view',
      },
      {
        id: 'accessories',
        label: 'Accessories',
        href: '/inventory/accessories',
        icon: PuzzlePiece,
        permission: 'accessories.manage',
      },
      {
        id: 'consumables',
        label: 'Consumables',
        href: '/inventory/consumables',
        icon: Drop,
        permission: 'consumables.manage',
      },
      {
        id: 'components',
        label: 'Components',
        href: '/inventory/components',
        icon: Cpu,
        permission: 'components.manage',
      },
      {
        id: 'licenses',
        label: 'Licenses',
        href: '/inventory/licenses',
        icon: Key,
        permission: 'licenses.view',
      },
      {
        id: 'networking',
        label: 'Networking',
        href: '/inventory/networking',
        icon: Network,
        permission: 'networking.view',
      },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    icon: FileText,
    separator: true, // Separator before Reports
    children: [
      {
        id: 'audit-log',
        label: 'Audit log',
        href: '/audit',
        icon: ClipboardText,
        permission: 'audit.view',
      },
      {
        id: 'board',
        label: 'Board',
        href: '/operations/board',
        icon: Kanban,
        permission: 'board.managePersonal',
      },
      {
        id: 'inventory-changes',
        label: 'Inventory changes',
        href: '/inventory-changes',
        icon: TrendUp,
        permission: 'audit.view',
      },
      {
        id: 'equipment-history',
        label: 'Equipment history',
        href: '/reports/equipment-history',
        icon: ClockCounterClockwise,
        permission: 'equipment.view',
      },
      {
        id: 'assignments-history',
        label: 'Assignment history',
        href: '/assignments',
        icon: CheckSquare,
        permission: 'audit.view',
      },
      {
        id: 'transfer-history',
        label: 'Transfer history',
        href: '/transfer-history',
        icon: ArrowRight,
        permission: 'audit.view',
      },
      {
        id: 'recovery-history',
        label: 'Recovery history',
        href: '/recovery-history',
        icon: ArrowCounterClockwise,
        permission: 'audit.view',
      },
    ],
  },
]

export function getNavigationForRole(
  role: string,
  userPermissions?: {
    hasFullAccess?: boolean
    permissions?: Partial<PermissionMap>
    canManageUsers?: boolean
    canManageOffices?: boolean
    canManageEquipmentTypes?: boolean
    canManageBackups?: boolean
  }
): NavigationItem[] {
  const roleNormalized = role.toLowerCase()

  const matchesRole = (required?: string[]) => {
    if (!required || required.length === 0) return true
    return required.some((r) => r.toLowerCase() === roleNormalized)
  }

  const matchesPermission = (permission?: PermissionKey) => {
    if (!permission || userPermissions?.hasFullAccess) return true
    return userPermissions?.permissions?.[permission] === true
  }

  return navigationItems.reduce<NavigationItem[]>((result, item) => {
      const newItem = { ...item }
      if (newItem.children) {
        newItem.children = newItem.children.filter(
          (child) => matchesRole(child.roles) && matchesPermission(child.permission),
        )
      }
      const hasVisibleChildren = Boolean(newItem.children?.length)
      if (
        matchesRole(newItem.roles) &&
        matchesPermission(newItem.permission) &&
        (!item.children || hasVisibleChildren || Boolean(newItem.href))
      ) {
        result.push(newItem)
      }
      return result
    }, [])
}
