'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CaretRight, House } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import { navigationItems } from '@/lib/navigation'

// Map route segments to friendly names
const routeNameMap: Record<string, string> = {
  dashboard: 'Dashboard',
  'get-started': 'Get Started',
  employees: 'Employees',
  inventory: 'Inventory',
  equipment: 'Equipment',
  assignments: 'Assignments History',
  manage: 'Manage',
  users: 'Users',
  offices: 'Offices',
  audit: 'Audit Log',
  'inventory-changes': 'Inventory Changes',
  'transfer-history': 'Transfer History',
  'recovery-history': 'Recovery History',
  transfers: 'Transfers',
  recover: 'Recover Equipment',
  operations: 'Operations',
  board: 'Board',
  profile: 'Profile',
  backups: 'Backups',
  export: 'Export',
  'custom-equipment': 'Equipment Management',
  'onboards-history': 'Onboards History',
  'offboards-history': 'Offboards History',
}

// Helper function to find navigation item by href
function findNavItemByHref(href: string, items: typeof navigationItems): typeof navigationItems[0] | null {
  for (const item of items) {
    if (item.href === href) {
      return item
    }
    if (item.children) {
      const found = findNavItemByHref(href, item.children)
      if (found) return found
    }
  }
  return null
}

export function Breadcrumbs() {
  const pathname = usePathname()
  
  // Handle query params for manage page tabs
  const segments = pathname.split('/').filter(Boolean)
  
  // Build breadcrumb items
  const breadcrumbs: Array<{ label: string; href?: string; icon: Icon }> = [
    {
      label: 'Dashboard',
      href: '/dashboard',
      icon: House,
    },
  ]

  // Build path progressively
  let currentPath = ''
  for (let i = 0; i < segments.length; i++) {
    currentPath += `/${segments[i]}`
    
    // Skip if this is the dashboard (already added as first breadcrumb)
    if (currentPath === '/dashboard') {
      continue
    }
    
    // Try to find in navigation first (strip query params for matching)
    const navItem = findNavItemByHref(currentPath.split('?')[0], navigationItems)
    if (navItem) {
      breadcrumbs.push({
        label: navItem.label,
        href: currentPath,
        icon: navItem.icon,
      })
    } else {
      // Fallback to route name map or formatted segment
      const segment = segments[i]
      const label = routeNameMap[segment] || segment.charAt(0).toUpperCase() + segment.slice(1).replace(/-/g, ' ')
      breadcrumbs.push({
        label,
        icon: CaretRight,
      })
    }
  }

  // Note: We ignore 'action' query parameter in breadcrumbs (used for opening dialogs)
  // Note: Manage sub-pages are now separate routes, so no need to handle query params

  return (
    <nav className="flex items-center space-x-2 text-sm" aria-label="Breadcrumb">
      {breadcrumbs.map((crumb, index) => {
        const isLast = index === breadcrumbs.length - 1
        const Icon = crumb.icon
        const uniqueKey = `${crumb.href || 'label'}-${crumb.label}`

        if (isLast || !crumb.href) {
          return (
            <div key={uniqueKey} className="flex items-center space-x-2">
              <Icon className="h-4 w-4 text-muted-foreground" weight="fill" />
              <span className="font-medium text-foreground">{crumb.label}</span>
            </div>
          )
        }

        return (
          <div key={uniqueKey} className="flex items-center space-x-2">
            <Link
              href={crumb.href}
              className="flex items-center space-x-2 text-muted-foreground hover:text-foreground transition-colors"
            >
              {index === 0 ? (
                <Icon className="h-4 w-4" />
              ) : (
                <CaretRight className="h-4 w-4" />
              )}
              <span>{crumb.label}</span>
            </Link>
          </div>
        )
      })}
    </nav>
  )
}
