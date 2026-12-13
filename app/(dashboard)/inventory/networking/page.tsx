'use client'


import { memo, useEffect, useState, useCallback, useRef, useMemo } from 'react'
import 'reactflow/dist/style.css'
import nextDynamic from 'next/dynamic'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { parseStandardAssetTag } from '@/lib/asset-tag-format'
import { searchPlaceholder } from '@/lib/search-contracts'
import { AssetTagLabel } from '@/components/inventory/asset-tag-field'
import {
  ArrowCounterClockwise,
  CaretDown,
  Cloud,
  Cpu,
  Cube,
  Database,
  Gear,
  HardDrive,
  HardDrives,
  Lightning,
  ListBullets,
  LockKey,
  MagnifyingGlass,
  Network,
  PencilSimple,
  PlugsConnected,
  Plus,
  Radio,
  Scales,
  ShieldCheck,
  SquaresFour,
  Trash,
  WifiHigh,
  X,
} from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { CopyButton } from '@/components/ui/copy-button'
import { useUrlParams } from '@/lib/url-params'
import {
  NETWORKING_CANVAS_LAYOUT,
  findNextAvailableNetworkingCanvasPosition,
  getDefaultNetworkingCanvasPosition,
} from '@/lib/networking-canvas-layout'
import {
  Node,
  Edge,
  addEdge,
  useNodesState,
  useEdgesState,
  Connection,
  Background,
  Controls,
  NodeTypes,
  EdgeTypes,
  getBezierPath,
  EdgeProps,
  BaseEdge,
  Handle,
  Position,
  ConnectionMode,
  ReactFlowInstance,
} from 'reactflow'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DEFAULT_NETWORKING_FIELD_SETTINGS, type NetworkingFieldSettings } from '@/lib/networking-fields'

const Edit = PencilSimple
const Trash2 = Trash
const Search = MagnifyingGlass
const LayoutGrid = SquaresFour
const List = ListBullets
const Settings = Gear
const ChevronDown = CaretDown
const Router = PlugsConnected
const Activity = Network
const Wifi = WifiHigh
const Shield = ShieldCheck
const Scale = Scales
const Lock = LockKey
const Server = HardDrives
const Cable = PlugsConnected
const Zap = Lightning
const Box = Cube

// Lazy load ReactFlow component to reduce initial bundle size
const ReactFlow = nextDynamic(
  () => import('reactflow').then((mod) => mod.default),
  { 
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center h-full">
        <div className="text-center text-muted-foreground">
          <Network className="h-12 w-12 mx-auto mb-3 opacity-50 animate-pulse" />
          <p className="text-sm">Loading network diagram...</p>
        </div>
      </div>
    )
  }
)

interface NetworkingEquipment {
  id: string
  name: string
  assetTag: string | null
  type: {
    id: string
    name: string
    icon: string | null
  }
  office: {
    id: string
    name: string
  }
  ipAddress: string | null
  macAddress: string | null
  model: string | null
  serialNumber: string | null
  room: string | null
  rack: string | null
  port: string | null
  positionX: number | null
  positionY: number | null
  status: string
  notes: string | null
  connectionsFrom: Array<{
    id: string
    toEquipment: NetworkingEquipment
    connectionType: string
    fromPort: string | null
    toPort: string | null
  }>
  connectionsTo: Array<{
    id: string
    fromEquipment: NetworkingEquipment
    connectionType: string
    fromPort: string | null
    toPort: string | null
  }>
}

interface NetworkingEquipmentType {
  id: string
  name: string
  icon: string | null
}

interface Office {
  id: string
  name: string
}

const EMPTY_NETWORKING_TYPES: NetworkingEquipmentType[] = []
const EMPTY_OFFICES: Office[] = []
const NETWORKING_PAGE_SIZE = DEFAULT_PAGE_SIZE
const NETWORKING_EDGE_PARTICLE_COUNT = 2
const NETWORKING_EDGE_ANIMATION_DURATION = 3.8

type NetworkingSortKey = 'name' | 'type' | 'office' | 'ip' | 'model' | 'status'
type SortDirection = 'asc' | 'desc'

interface NetworkingFilters {
  device: string
  type: string
  ipMac: string
  hardware: string
  office: string
}

const emptyNetworkingFilters: NetworkingFilters = {
  device: '',
  type: '',
  ipMac: '',
  hardware: '',
  office: '',
}

const matchesNetworkingFilter = (value: string | null | undefined, filter: string) => {
  const query = filter.trim().toLowerCase()
  if (!query) return true
  return String(value || '').toLowerCase().includes(query)
}

interface NetworkingConnection {
  id: string
  fromEquipmentId: string
  toEquipmentId: string
  connectionType: string
  fromPort: string | null
  toPort: string | null
  sourceHandle: string | null
  targetHandle: string | null
}

const CONNECTION_TYPE_OPTIONS = ['Ethernet', 'Fiber', 'Wi-Fi', 'VPN', 'Management', 'Other']

const NETWORKING_NODE_HANDLE_SIDES = [
  { id: 'node-top', position: Position.Top },
  { id: 'node-right', position: Position.Right },
  { id: 'node-bottom', position: Position.Bottom },
  { id: 'node-left', position: Position.Left },
] as const

const NETWORKING_NODE_ESTIMATED_WIDTH = 220
const NETWORKING_NODE_ESTIMATED_HEIGHT = 72

function getPreferredConnectionHandles(
  fromEquipment: NetworkingEquipment | undefined,
  toEquipment: NetworkingEquipment | undefined
) {
  if (
    !fromEquipment ||
    !toEquipment ||
    fromEquipment.positionX === null ||
    fromEquipment.positionY === null ||
    toEquipment.positionX === null ||
    toEquipment.positionY === null
  ) {
    return {
      sourceHandle: 'node-bottom',
      targetHandle: 'node-top',
    }
  }

  const fromCenter = {
    x: fromEquipment.positionX + NETWORKING_NODE_ESTIMATED_WIDTH / 2,
    y: fromEquipment.positionY + NETWORKING_NODE_ESTIMATED_HEIGHT / 2,
  }
  const toCenter = {
    x: toEquipment.positionX + NETWORKING_NODE_ESTIMATED_WIDTH / 2,
    y: toEquipment.positionY + NETWORKING_NODE_ESTIMATED_HEIGHT / 2,
  }
  const deltaX = toCenter.x - fromCenter.x
  const deltaY = toCenter.y - fromCenter.y

  if (Math.abs(deltaX) > Math.abs(deltaY)) {
    return deltaX >= 0
      ? { sourceHandle: 'node-right', targetHandle: 'node-left' }
      : { sourceHandle: 'node-left', targetHandle: 'node-right' }
  }

  return deltaY >= 0
    ? { sourceHandle: 'node-bottom', targetHandle: 'node-top' }
    : { sourceHandle: 'node-top', targetHandle: 'node-bottom' }
}

// Custom Equipment Node Component
const EquipmentNode = memo(function EquipmentNode({ data }: { data: any }) {
  return (
    <div className="min-w-[190px] rounded-lg border border-border/80 bg-card px-3 py-2 shadow-lg shadow-black/20">
      <div className="mb-1 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-md border border-border/70 bg-muted text-base">
          {data.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{data.label}</div>
          {data.ipAddress && (
            <div className="text-xs tabular-nums text-muted-foreground">{data.ipAddress}</div>
          )}
        </div>
        <div
          className={`h-2 w-2 rounded-full ${
            data.status === 'ACTIVE' ? 'bg-emerald-400' : 'bg-muted-foreground'
          }`}
        />
      </div>
      {NETWORKING_NODE_HANDLE_SIDES.map((handle) => (
        <div key={handle.id}>
          <Handle
            id={handle.id}
            type="target"
            position={handle.position}
            className="h-4 w-4 opacity-0"
          />
          <Handle
            id={handle.id}
            type="source"
            position={handle.position}
            className="h-3 w-3 border border-primary bg-primary"
          />
        </div>
      ))}
    </div>
  )
})

// Custom Animated Edge Component
const AnimatedEdge = memo(function AnimatedEdge({ id, sourceX, sourceY, targetX, targetY, style, data, markerEnd }: EdgeProps) {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
  })

  const isActive = data?.isActive ?? true
  const animationsPaused = data?.animationsPaused ?? false

  return (
    <>
      <BaseEdge id={id} path={edgePath} style={style} markerEnd={markerEnd} />
      {isActive && !animationsPaused && (
        <g aria-hidden="true">
          {Array.from({ length: NETWORKING_EDGE_PARTICLE_COUNT }).map((_, index) => (
            <circle key={`${id}-particle-${index}`} r="3" fill="#22d3ee" opacity="0.82">
              <animateMotion
                begin={`${index * (NETWORKING_EDGE_ANIMATION_DURATION / NETWORKING_EDGE_PARTICLE_COUNT)}s`}
                dur={`${NETWORKING_EDGE_ANIMATION_DURATION}s`}
                repeatCount="indefinite"
                path={edgePath}
              />
            </circle>
          ))}
        </g>
      )}
    </>
  )
})

// Define node types
const nodeTypes = {
  equipment: EquipmentNode,
}

// Define edge types
const edgeTypes = {
  animated: AnimatedEdge,
}

function useNetworkingPage() {
  const toast = useToast()
  const urlParams = useUrlParams()
  const queryClient = useQueryClient()
  const [equipment, setEquipment] = useState<NetworkingEquipment[]>([])
  const { data: equipmentTypesData, refetch: refetchEquipmentTypes } = useQuery<NetworkingEquipmentType[]>({
    queryKey: ['networking', 'equipment-types'],
    queryFn: async () => {
      const res = await fetch('/api/networking/equipment-types')
      if (!res.ok) {
        throw new Error('Failed to fetch equipment types')
      }
      return res.json()
    },
  })
  const equipmentTypes = equipmentTypesData ?? EMPTY_NETWORKING_TYPES
  const { data: officesData, refetch: refetchOffices } = useQuery<Office[]>({
    queryKey: ['offices'],
    queryFn: async () => {
      const res = await fetch('/api/offices')
      if (!res.ok) {
        throw new Error('Failed to fetch offices')
      }
      return res.json()
    },
  })
  const offices = officesData ?? EMPTY_OFFICES
  const [loading, setLoading] = useState(false)
  const [selectedOfficeId, setSelectedOfficeId] = useState<string>(() => urlParams.getParam('office', ''))
  const [viewMode, setViewMode] = useState<'table' | 'canvas'>(() => {
    const viewFromUrl = urlParams.getParam('view', 'table') as 'table' | 'canvas'
    return ['table', 'canvas'].includes(viewFromUrl) ? viewFromUrl : 'table'
  })
  const [searchQuery, setSearchQuery] = useState(() => urlParams.getParam('search', ''))
  const [networkingFilters, setNetworkingFilters] = useState<NetworkingFilters>(emptyNetworkingFilters)
  const [selectedType, setSelectedType] = useState<string>(() => urlParams.getParam('type', ''))
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL')
  const [sortKey, setSortKey] = useState<NetworkingSortKey>('name')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')
  const [currentPage, setCurrentPage] = useState(1)
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const editingEquipmentRef = useRef<NetworkingEquipment | null>(null)
  const [addTypeDialogOpen, setAddTypeDialogOpen] = useState(false)
  const [editTypeDialogOpen, setEditTypeDialogOpen] = useState(false)
  const [manageTypesDialogOpen, setManageTypesDialogOpen] = useState(false)
  const [editingType, setEditingType] = useState<NetworkingEquipmentType | null>(null)
  const [newTypeName, setNewTypeName] = useState('')
  const [selectedIcon, setSelectedIcon] = useState<string>('')
  const [typeDropdownOpen, setTypeDropdownOpen] = useState(false)
  const typeDropdownRef = useRef<HTMLDivElement>(null)
  const { data: networkingPermissions } = useQuery({
    queryKey: ['networking', 'permissions'],
    queryFn: async () => {
      try {
        const [userRes, permissionsRes] = await Promise.all([
          fetch('/api/users/me', { cache: 'no-store' }),
          fetch('/api/users/me/permissions', { cache: 'no-store' }),
        ])
        const [userData, permissionsData] = await Promise.all([
          userRes.ok ? userRes.json() : null,
          permissionsRes.ok ? permissionsRes.json() : null,
        ])
        const fullAccessRoles = ['Owner', 'IT Manager', 'IT Team Leader', 'IT Coordinator']
        const hasFullAccessRole = userData?.role?.name && fullAccessRoles.includes(userData.role.name)

        return {
          canManage: Boolean(userData?.canManageUsers || hasFullAccessRole),
          userOfficePermissions: permissionsData?.networkingOfficePermissions || [],
        }
      } catch (error) {
        console.error('Failed to check permissions:', error)
        return {
          canManage: false,
          userOfficePermissions: [],
        }
      }
    },
    staleTime: 60 * 1000,
  })
  const canManage = networkingPermissions?.canManage ?? false
  const userOfficePermissions = networkingPermissions?.userOfficePermissions ?? []
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    equipment: NetworkingEquipment | null
  } | null>(null)
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const nodeTypesMemo = useMemo(() => nodeTypes, [])
  const edgeTypesMemo = useMemo(() => edgeTypes, [])

  // React Flow state
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null)
  const hasInitializedView = useRef(false)
  const preservedViewport = useRef<{ x: number; y: number; zoom: number } | null>(null)
  const previousLayoutRef = useRef<Map<string, { x: number; y: number }> | null>(null)
  const [canUndoLayout, setCanUndoLayout] = useState(false)
  const [connectionPanelOpen, setConnectionPanelOpen] = useState(false)
  const [pendingConnection, setPendingConnection] = useState<Connection | null>(null)
  const [editingConnection, setEditingConnection] = useState<NetworkingConnection | null>(null)
  const [connectionForm, setConnectionForm] = useState({ connectionType: 'Ethernet', fromPort: '', toPort: '' })
  const [savingConnection, setSavingConnection] = useState(false)

  // Form state
  const [formData, setFormData] = useState({
    name: '',
    assetTagBase: '',
    assetTagSequence: '',
    typeId: '',
    officeId: '',
    ipAddress: '',
    macAddress: '',
    model: '',
    serialNumber: '',
    room: '',
    rack: '',
    port: '',
    status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
    notes: '',
  })

  const { data: networkingFieldData } = useQuery<{ settings: NetworkingFieldSettings }>({
    queryKey: ['settings', 'networking-fields'],
    queryFn: async () => {
      const response = await fetch('/api/settings/networking-fields')
      if (!response.ok) throw new Error('Failed to load networking field settings')
      return response.json()
    },
    staleTime: 60_000,
  })
  const networkingFields = networkingFieldData?.settings || DEFAULT_NETWORKING_FIELD_SETTINGS

  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ['settings', 'networking-fields'] })
    window.addEventListener('networkingFieldsChanged', refresh)
    return () => window.removeEventListener('networkingFieldsChanged', refresh)
  }, [queryClient])

  const animationResumeTimeoutRef = useRef<number | null>(null)

  // Update URL when office changes
  useEffect(() => {
    urlParams.updateUrl({
      office: selectedOfficeId || null,
    })
  }, [selectedOfficeId]) // eslint-disable-line react-doctor/exhaustive-deps

  // Update URL when view mode changes
  useEffect(() => {
    urlParams.updateUrl({
      view: viewMode !== 'table' ? viewMode : null,
    })
  }, [viewMode]) // eslint-disable-line react-doctor/exhaustive-deps

  // Update URL when search changes (debounced)
  useEffect(() => {
    urlParams.updateUrl({
      search: searchQuery || null,
    }, 300) // Debounce search by 300ms
  }, [searchQuery, urlParams])

  // Update URL when type filter changes
  useEffect(() => {
    urlParams.updateUrl({
      type: selectedType || null,
    })
  }, [selectedType, urlParams])

  // Update canvas edges when equipment status changes (to update animation state)
  useEffect(() => {
    if (viewMode !== 'canvas' || !Array.isArray(equipment) || equipment.length === 0) {
      return
    }

    // Create a map of equipment statuses for quick lookup
    const equipmentStatusMap = new Map<string, string>()
    equipment.forEach(eq => equipmentStatusMap.set(eq.id, eq.status))

    // Re-evaluate edges based on current equipment status
    setEdges((currentEdges) => {
      if (!Array.isArray(currentEdges) || currentEdges.length === 0) {
        return currentEdges
      }

      return currentEdges.map((edge) => {
          const fromStatus = equipmentStatusMap.get(edge.source)
          const toStatus = equipmentStatusMap.get(edge.target)
          const isActive = fromStatus === 'ACTIVE' && toStatus === 'ACTIVE'
          
          // Only update if status actually changed
          if (edge.data?.isActive === isActive) {
            return edge
          }
          
          return {
            ...edge,
            animated: false,
            style: {
              stroke: isActive ? '#3b82f6' : '#b1b1b7',
              strokeWidth: 2,
            },
            data: {
              ...edge.data,
              isActive,
            },
          }
      })
    })
  }, [equipment, setEdges, viewMode])

  // Reset before the fit effect runs so entering Canvas always starts from a
  // complete, centered topology even when the React Flow instance is reused.
  useEffect(() => {
    hasInitializedView.current = false
  }, [selectedOfficeId, viewMode])

  // Center the complete topology whenever the canvas is entered or its office changes.
  useEffect(() => {
    if (viewMode === 'canvas' && reactFlowInstance && nodes.length > 0 && !hasInitializedView.current) {
      const timeoutId = window.setTimeout(() => {
        window.requestAnimationFrame(() => {
          reactFlowInstance.fitView({ padding: 0.18, minZoom: 0.45, maxZoom: 1.1, duration: 300 })
          hasInitializedView.current = true
        })
      }, 80)

      return () => window.clearTimeout(timeoutId)
    }
  }, [nodes.length, reactFlowInstance, viewMode, selectedOfficeId])

  // Prevent page scrolling when canvas view is active
  useEffect(() => {
    if (viewMode === 'canvas') {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [selectedOfficeId, viewMode]) // eslint-disable-line react-doctor/exhaustive-deps

  const setCanvasEdgeAnimationsPaused = useCallback((paused: boolean) => {
    setEdges((currentEdges) => currentEdges.map((edge) => {
      if (edge.data?.animationsPaused === paused) {
        return edge
      }
      return {
        ...edge,
        data: {
          ...edge.data,
          animationsPaused: paused,
        },
      }
    }))
  }, [setEdges])

  const pauseCanvasAnimations = useCallback(() => {
    if (animationResumeTimeoutRef.current) {
      window.clearTimeout(animationResumeTimeoutRef.current)
      animationResumeTimeoutRef.current = null
    }
    setCanvasEdgeAnimationsPaused(true)
  }, [setCanvasEdgeAnimationsPaused])

  const resumeCanvasAnimationsSoon = useCallback((delay = 180) => {
    if (animationResumeTimeoutRef.current) {
      window.clearTimeout(animationResumeTimeoutRef.current)
    }
    animationResumeTimeoutRef.current = window.setTimeout(() => {
      animationResumeTimeoutRef.current = null
      setCanvasEdgeAnimationsPaused(false)
    }, delay)
  }, [setCanvasEdgeAnimationsPaused])

  const fetchOffices = useCallback(async () => {
    await refetchOffices()
  }, [refetchOffices])

  const fetchEquipmentTypes = useCallback(async () => {
    await refetchEquipmentTypes()
  }, [refetchEquipmentTypes])

  const handleAddType = async () => {
    if (!newTypeName.trim()) {
      toast.showWarning('Please enter a type name')
      return
    }

    try {
      const res = await fetch('/api/networking/equipment-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newTypeName.trim(),
          icon: selectedIcon || null,
        }),
      })

      if (res.ok) {
        const newType = await res.json()
        queryClient.setQueryData<NetworkingEquipmentType[]>(
          ['networking', 'equipment-types'],
          (previous = []) => [...previous, newType]
        )
        setAddTypeDialogOpen(false)
        setNewTypeName('')
        setSelectedIcon('')
        toast.showSuccess('Equipment type created successfully')
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('networkingTypesChanged'))
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to create equipment type')
      }
    } catch (error) {
      console.error('Failed to create equipment type:', error)
      toast.showError('Failed to create equipment type')
    }
  }

  const handleEditType = (type: NetworkingEquipmentType) => {
    setEditingType(type)
    setNewTypeName(type.name)
    setSelectedIcon(type.icon || '')
    setEditTypeDialogOpen(true)
  }

  const handleUpdateType = async () => {
    if (!editingType || !newTypeName.trim()) {
      toast.showWarning('Please enter a type name')
      return
    }

    try {
      const res = await fetch('/api/networking/equipment-types', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingType.id,
          name: newTypeName.trim(),
          icon: selectedIcon || null,
        }),
      })

      if (res.ok) {
        const updated = await res.json()
        queryClient.setQueryData<NetworkingEquipmentType[]>(
          ['networking', 'equipment-types'],
          (previous = []) => previous.map((type) => (type.id === updated.id ? updated : type))
        )
        setEditTypeDialogOpen(false)
        setEditingType(null)
        setNewTypeName('')
        setSelectedIcon('')
        toast.showSuccess('Equipment type updated successfully')
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('networkingTypesChanged'))
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to update equipment type')
      }
    } catch (error) {
      console.error('Failed to update equipment type:', error)
      toast.showError('Failed to update equipment type')
    }
  }

  const handleDeleteType = async (typeId: string) => {
    toast.showConfirm(
      'Are you sure you want to delete this equipment type? This action cannot be undone.',
      async () => {
        try {
          const res = await fetch(`/api/networking/equipment-types?id=${typeId}`, {
            method: 'DELETE',
          })

          if (res.ok) {
            queryClient.setQueryData<NetworkingEquipmentType[]>(
              ['networking', 'equipment-types'],
              (previous = []) => previous.filter((type) => type.id !== typeId)
            )
            if (selectedType === typeId) {
              setSelectedType('')
            }
            setEditTypeDialogOpen(false)
            setEditingType(null)
            toast.showSuccess('Equipment type deleted successfully')
            // Dispatch event to notify other components
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('networkingTypesChanged'))
            }
          } else {
            const error = await res.json()
            toast.showError(error.error || 'Failed to delete equipment type')
          }
        } catch (error) {
          console.error('Failed to delete equipment type:', error)
          toast.showError('Failed to delete equipment type')
        }
      }
    )
  }

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (typeDropdownRef.current && event.target instanceof Element && !typeDropdownRef.current.contains(event.target)) {
        setTypeDropdownOpen(false)
      }
    }

    if (typeDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [typeDropdownOpen])

  // Networking-related icons for selection
  const networkingIcons = useMemo(() => [
    { name: 'Network', icon: Network, value: '🌐' },
    { name: 'Router', icon: Router, value: '📡' },
    { name: 'Switch', icon: Activity, value: '🔀' },
    { name: 'Access Point', icon: Wifi, value: '📶' },
    { name: 'Firewall', icon: Shield, value: '🛡️' },
    { name: 'Load Balancer', icon: Scale, value: '⚖️' },
    { name: 'Modem', icon: Radio, value: '📻' },
    { name: 'VPN', icon: Lock, value: '🔒' },
    { name: 'Server', icon: Server, value: '🖥️' },
    { name: 'Storage', icon: HardDrive, value: '💾' },
    { name: 'Cable', icon: Cable, value: '🔌' },
    { name: 'Cloud', icon: Cloud, value: '☁️' },
    { name: 'Database', icon: Database, value: '🗄️' },
    { name: 'CPU', icon: Cpu, value: '⚙️' },
    { name: 'Zap', icon: Zap, value: '⚡' },
    { name: 'Box', icon: Box, value: '📦' },
    { name: 'Internet Provider', icon: Network, value: '🌍' },
    { name: 'Network Gateway', icon: Router, value: '🚪' },
    { name: 'Wireless Controller', icon: Radio, value: '📲' },
    { name: 'Equipment Rack', icon: Server, value: '🗼' },
    { name: 'Network Attached Storage', icon: HardDrive, value: '🗃️' },
    { name: 'Power Distribution', icon: Zap, value: '🔋' },
    { name: 'Network Monitoring', icon: Activity, value: '📈' },
    { name: 'Branch Office', icon: Cloud, value: '🏢' },
  ], [])

  const fetchEquipment = useCallback(async (officeId = selectedOfficeId, includeConnections = false) => {
    try {
      setLoading(true)
      const fetchPage = async (page: number) => {
        const params = new URLSearchParams({
          limit: includeConnections ? '100' : '500',
          page: String(page),
          includeConnections: includeConnections ? 'true' : 'false',
        })
        if (officeId) params.set('officeId', officeId)
        const response = await fetch(`/api/networking/equipment?${params.toString()}`)
        if (!response.ok) throw new Error('Failed to fetch networking equipment')
        return response.json() as Promise<{
          equipment?: NetworkingEquipment[]
          pagination?: { totalPages?: number }
        } | NetworkingEquipment[]>
      }

      const firstPage = await fetchPage(1)
      const firstItems = Array.isArray(firstPage) ? firstPage : (firstPage.equipment || [])
      const totalPages = Array.isArray(firstPage) ? 1 : Math.max(1, firstPage.pagination?.totalPages || 1)
      const remainingPages = totalPages > 1
        ? await Promise.all(Array.from({ length: totalPages - 1 }, (_, index) => fetchPage(index + 2)))
        : []
      const equipmentList = [
        ...firstItems,
        ...remainingPages.flatMap((page) => Array.isArray(page) ? page : (page.equipment || [])),
      ]
      setEquipment(equipmentList)
      return equipmentList
    } catch (error) {
      console.error('Failed to fetch equipment:', error)
      toast.showError('Failed to load networking equipment')
    } finally {
      setLoading(false)
    }
    return []
  }, [selectedOfficeId, toast])

  useEffect(() => {
    if (viewMode === 'table') void fetchEquipment(selectedOfficeId, false)
  }, [fetchEquipment, selectedOfficeId, viewMode])

  const canManageOffice = (officeId: string) => {
    if (canManage) return true
    return userOfficePermissions.includes(officeId)
  }

  // Automatic layout algorithm for network topology
  const calculateAutoLayout = useCallback((equipmentList: NetworkingEquipment[]): Map<string, { x: number; y: number }> => {
    const positions = new Map<string, { x: number; y: number }>()
    if (equipmentList.length === 0) return positions

    // Constants for layout - optimized to fit within visible canvas
    const HORIZONTAL_SPACING = NETWORKING_CANVAS_LAYOUT.horizontalSpacing
    const VERTICAL_SPACING = NETWORKING_CANVAS_LAYOUT.verticalSpacing
    const START_Y = NETWORKING_CANVAS_LAYOUT.startY
    const BRANCH_SPREAD = NETWORKING_CANVAS_LAYOUT.branchSpread

    // Build connection graph
    const connections = new Map<string, Set<string>>()
    const reverseConnections = new Map<string, Set<string>>()
    const allConnections = new Map<string, Set<string>>() // Bidirectional
    
    equipmentList.forEach(eq => {
      connections.set(eq.id, new Set())
      reverseConnections.set(eq.id, new Set())
      allConnections.set(eq.id, new Set())
    })

    equipmentList.forEach(eq => {
      eq.connectionsFrom.forEach(conn => {
        connections.get(eq.id)?.add(conn.toEquipment.id)
        reverseConnections.get(conn.toEquipment.id)?.add(eq.id)
        allConnections.get(eq.id)?.add(conn.toEquipment.id)
        allConnections.get(conn.toEquipment.id)?.add(eq.id)
      })
    })

    // Find root nodes (nodes with no incoming connections) - typically ISP
    const rootNodes = equipmentList.filter(eq => {
      const incoming = reverseConnections.get(eq.id)
      return !incoming || incoming.size === 0
    })

    // If no clear root, find node with most connections or ISP type
    let root: NetworkingEquipment | null = null
    if (rootNodes.length > 0) {
      // Prefer ISP type as root
      root = rootNodes.find(eq => eq.type.name.toLowerCase().includes('isp')) || rootNodes[0]
    } else {
      // Find node with least incoming connections
      root = equipmentList.reduce((min, eq) => {
        const minIncoming = reverseConnections.get(min.id)?.size || 0
        const eqIncoming = reverseConnections.get(eq.id)?.size || 0
        return eqIncoming < minIncoming ? eq : min
      }, equipmentList[0])
    }

    if (!root) return positions

    // Tree-based layout: position children relative to their parents
    const visited = new Set<string>()
    const parentMap = new Map<string, string | null>() // Track parent for each node
    const childrenMap = new Map<string, NetworkingEquipment[]>() // Track children for each node
    const layerMap = new Map<string, number>()
    const equipmentById = new Map(equipmentList.map(eq => [eq.id, eq]))

    // BFS to build tree structure and assign layers
    // Use minimum layer when a node has multiple parents
    const queue: { eq: NetworkingEquipment; layer: number; parentId: string | null }[] = [
      { eq: root, layer: 0, parentId: null }
    ]
    layerMap.set(root.id, 0)
    parentMap.set(root.id, null)
    visited.add(root.id)

    while (queue.length > 0) {
      const { eq, layer, parentId } = queue.shift()!

      // Track children
      if (!childrenMap.has(eq.id)) {
        childrenMap.set(eq.id, [])
      }

      // Add children to next layer
      const children = connections.get(eq.id) || new Set()
      children.forEach(childId => {
        const childLayer = layer + 1
        const existingLayer = layerMap.get(childId)
        
        // If not visited, or if this path gives a shorter layer, use it
        if (!visited.has(childId) || (existingLayer !== undefined && childLayer < existingLayer)) {
          if (!visited.has(childId)) {
            visited.add(childId)
          }
          
          const childEq = equipmentById.get(childId)
          if (childEq) {
            // Update layer if this is shorter
            if (existingLayer === undefined || childLayer < existingLayer) {
              layerMap.set(childId, childLayer)
              parentMap.set(childId, eq.id)
              
              // Remove from old parent's children if it was there
              if (existingLayer !== undefined) {
                const oldParentId = parentMap.get(childId)
                if (oldParentId) {
                  const oldParentChildren = childrenMap.get(oldParentId) || []
                  childrenMap.set(oldParentId, oldParentChildren.filter(c => c.id !== childId))
                }
              }
              
              // Add to new parent's children
              childrenMap.get(eq.id)?.push(childEq)
            }
            
            queue.push({ eq: childEq, layer: childLayer, parentId: eq.id })
          }
        }
      })
    }

    // Handle unvisited nodes (disconnected components)
    equipmentList.forEach(eq => {
      if (!visited.has(eq.id)) {
        const maxLayer = Math.max(...Array.from(layerMap.values()), -1) + 1
        layerMap.set(eq.id, maxLayer)
        parentMap.set(eq.id, null)
        if (!childrenMap.has(eq.id)) {
          childrenMap.set(eq.id, [])
        }
      }
    })

    // For nodes with multiple parents, choose the one with the lowest layer
    const getPrimaryParent = (eqId: string): string | null => {
      const parentId = parentMap.get(eqId)
      if (!parentId) return null
      
      // Check if this node has multiple incoming connections
      const incoming = reverseConnections.get(eqId) || new Set()
      if (incoming.size <= 1) return parentId
      
      // Find parent with lowest layer
      let bestParent: string | null = parentId
      let bestLayer = layerMap.get(parentId) ?? Infinity
      
      incoming.forEach(parentCandidateId => {
        const candidateLayer = layerMap.get(parentCandidateId) ?? Infinity
        if (candidateLayer < bestLayer) {
          bestLayer = candidateLayer
          bestParent = parentCandidateId
        }
      })
      
      return bestParent
    }

    // Recursive function to position nodes in a tree structure
    const positionNode = (eqId: string, parentX: number | null, parentY: number | null, layer: number, branchOffset: number = 0): void => {
      if (positions.has(eqId)) return // Already positioned

      const eq = equipmentList.find(e => e.id === eqId)
      if (!eq) return

      const children = childrenMap.get(eqId) || []
      const layerNum = layerMap.get(eqId) ?? layer
      
      // Calculate position
      let x: number
      let y: number

      if (parentX === null || parentY === null) {
        // Root node - center at top
        const rootPosition = getDefaultNetworkingCanvasPosition(0)
        x = rootPosition.x
        y = rootPosition.y
      } else {
        // Position relative to parent, with branch offset for multiple children
        x = parentX + branchOffset
        y = START_Y + layerNum * VERTICAL_SPACING
      }

      positions.set(eqId, { x, y })

      // Position children
      if (children.length > 0) {
        if (children.length === 1) {
          // Single child - position directly below parent
          positionNode(children[0].id, x, y, layerNum + 1, 0)
        } else {
          // Multiple children - spread them horizontally, but more compact
          // Adjust spread based on number of children to keep it compact
          const maxSpread = Math.min(BRANCH_SPREAD, children.length * HORIZONTAL_SPACING)
          const spacing = children.length > 1 ? maxSpread / (children.length - 1) : 0
          const startOffset = -maxSpread / 2

          children.forEach((child, index) => {
            const childOffset = startOffset + index * spacing
            positionNode(child.id, x, y, layerNum + 1, childOffset)
          })
        }
      }
    }

    // Start positioning from root
    positionNode(root.id, null, null, 0, 0)

    // Handle nodes that weren't reached (disconnected or have multiple parents)
    equipmentList.forEach(eq => {
      if (!positions.has(eq.id)) {
        const primaryParentId = getPrimaryParent(eq.id)
        const layerNum = layerMap.get(eq.id) ?? 0
        
        if (primaryParentId && positions.has(primaryParentId)) {
          // Position relative to primary parent
          const parentPos = positions.get(primaryParentId)!
          const parentChildren = childrenMap.get(primaryParentId) || []
          const childIndex = parentChildren.findIndex(c => c.id === eq.id)
          
          if (childIndex >= 0 && parentChildren.length > 1) {
            // This child should have been positioned, but wasn't - position it now
            const totalSpread = BRANCH_SPREAD
            const spacing = totalSpread / (parentChildren.length - 1)
            const startOffset = -totalSpread / 2
            const offset = startOffset + childIndex * spacing
            positions.set(eq.id, {
              x: parentPos.x + offset,
              y: START_Y + layerNum * VERTICAL_SPACING
            })
          } else {
            // Position directly below parent
            positions.set(eq.id, {
              x: parentPos.x,
              y: START_Y + layerNum * VERTICAL_SPACING
            })
          }
        } else {
          // Disconnected node - position at a reasonable location
          const fallbackPosition = findNextAvailableNetworkingCanvasPosition(Array.from(positions.values()))
          positions.set(eq.id, fallbackPosition)
        }
      }
    })

    return positions
  }, [])

  const restorePreservedViewport = useCallback(() => {
    if (viewMode !== 'canvas' || !reactFlowInstance || !hasInitializedView.current || !preservedViewport.current) {
      return
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (reactFlowInstance && preservedViewport.current) {
          reactFlowInstance.setViewport(preservedViewport.current, { duration: 0 })
        }
      })
    })
  }, [reactFlowInstance, viewMode])

  const updateCanvasNodes = useCallback((equipmentList: NetworkingEquipment[], officeId: string) => {
    // Filter equipment by selected office to ensure only current office equipment is shown
    if (!Array.isArray(equipmentList)) return
    const officeEquipment = equipmentList.filter((eq) => eq.office.id === officeId)
    
    if (officeEquipment.length === 0) {
      setNodes([])
      return
    }
    
    // Check if any equipment needs auto-layout (has null positions)
    const hasNullPositions = officeEquipment.some(eq => eq.positionX === null || eq.positionY === null)
    
    // Automatic layout is only allowed for brand-new nodes without saved positions.
    // Existing user-arranged positions are authoritative and never inferred as "legacy".
    const needsAutoLayout = hasNullPositions
    const autoLayoutPositions = needsAutoLayout ? calculateAutoLayout(officeEquipment) : null

    // Save auto-layout positions to database if needed (fire and forget)
    if (autoLayoutPositions && autoLayoutPositions.size > 0) {
      const savePromises: Promise<void>[] = []
      autoLayoutPositions.forEach((pos, eqId) => {
        const eq = officeEquipment.find(e => e.id === eqId)
        if (eq && (eq.positionX === null || eq.positionY === null)) {
          savePromises.push(
            fetch(`/api/networking/equipment/${eqId}/position`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                positionX: pos.x,
                positionY: pos.y,
              }),
            })
              .then(() => {
                // Update local equipment state
                setEquipment(prev => prev.map(e => 
                  e.id === eqId 
                    ? { ...e, positionX: pos.x, positionY: pos.y }
                    : e
                ))
              })
              .catch(error => {
                console.error('Failed to save auto-layout position:', error)
              })
          )
        }
      })
      // Don't await - let it save in background
      Promise.all(savePromises).catch(() => {})
    }
    
    // Preserve existing node positions when updating
    setNodes((currentNodes) => {
      const nodePositionMap = new Map(currentNodes.map(node => [node.id, node.position]))
      
      const newNodes: Node[] = officeEquipment.map((eq, index) => {
        // Use existing position if available, otherwise use saved position or auto-layout
        const existingPosition = nodePositionMap.get(eq.id)
        const savedPosition = eq.positionX !== null && eq.positionY !== null 
          ? { x: eq.positionX, y: eq.positionY }
          : null
        const autoPosition = autoLayoutPositions?.get(eq.id) || null
        
        return {
          id: eq.id,
          type: 'equipment',
          position: existingPosition || savedPosition || autoPosition || getDefaultNetworkingCanvasPosition(index),
          data: {
            label: eq.name,
            equipment: eq,
            icon: eq.type.icon || '📡',
            ipAddress: eq.ipAddress,
            status: eq.status,
            connectionsFrom: eq.connectionsFrom,
            connectionsTo: eq.connectionsTo,
          },
        }
      })
      
      return newNodes
    })
    restorePreservedViewport()
  }, [calculateAutoLayout, restorePreservedViewport, setEquipment, setNodes])

  const updateCanvasEdges = useCallback((connections: NetworkingConnection[]) => {
    const newEdges: Edge[] = connections.map((conn) => {
      const fromEquipment = equipment.find(e => e.id === conn.fromEquipmentId)
      const toEquipment = equipment.find(e => e.id === conn.toEquipmentId)
      const isActive = fromEquipment?.status === 'ACTIVE' && toEquipment?.status === 'ACTIVE'
      const handles = getPreferredConnectionHandles(fromEquipment, toEquipment)
      
      return {
        id: conn.id,
        source: conn.fromEquipmentId,
        target: conn.toEquipmentId,
        sourceHandle: conn.sourceHandle || handles.sourceHandle,
        targetHandle: conn.targetHandle || handles.targetHandle,
        label: `${conn.connectionType}${conn.fromPort ? ` (${conn.fromPort}→${conn.toPort || ''})` : ''}`,
        type: 'animated',
        animated: false,
        style: {
          stroke: isActive ? '#22d3ee' : '#71717a',
          strokeWidth: 2,
        },
        data: {
          isActive,
          animationsPaused: false,
          connection: conn,
        },
      }
    })
    setEdges(newEdges)
  }, [equipment, setEdges])

  const fetchConnections = useCallback(async (officeId = selectedOfficeId) => {
    if (!officeId) {
      setEdges([])
      return
    }
    try {
      const res = await fetch(`/api/networking/connections?officeId=${officeId}`)
      if (res.ok) {
        const data = await res.json()
        updateCanvasEdges(data)
      }
    } catch (error) {
      console.error('Failed to fetch connections:', error)
    }
  }, [selectedOfficeId, setEdges, updateCanvasEdges])

  const resolveCanvasOfficeId = useCallback(() => {
    if (selectedOfficeId) {
      return selectedOfficeId
    }

    if (networkingFilters.office) {
      const officeFromFilter = offices.find((office) => office.name === networkingFilters.office)
      if (officeFromFilter) {
        return officeFromFilter.id
      }

      const equipmentFromFilter = equipment.find((eq) => eq.office.name === networkingFilters.office)
      if (equipmentFromFilter) {
        return equipmentFromFilter.office.id
      }
    }

    return ''
  }, [equipment, networkingFilters.office, offices, selectedOfficeId])

  const handleOfficeChange = useCallback((officeId: string) => {
    setCurrentPage(1)
    setSelectedOfficeId(officeId)
    if (viewMode === 'canvas') {
      void fetchEquipment(officeId, true).then((equipmentList) => {
        updateCanvasNodes(equipmentList, officeId)
      })
      void fetchConnections(officeId)
    }
  }, [fetchConnections, fetchEquipment, updateCanvasNodes, viewMode])

  const handleViewModeChange = useCallback((mode: 'table' | 'canvas') => {
    if (mode === 'table') {
      setViewMode(mode)
      return
    }

    const officeId = resolveCanvasOfficeId()
    if (!officeId) {
      toast.showWarning('Select an office before opening the network canvas')
      return
    }

    if (officeId !== selectedOfficeId) {
      setSelectedOfficeId(officeId)
    }

    setViewMode(mode)
    void fetchEquipment(officeId, true).then((equipmentList) => {
      updateCanvasNodes(equipmentList, officeId)
    })
    void fetchConnections(officeId)
  }, [fetchConnections, fetchEquipment, resolveCanvasOfficeId, selectedOfficeId, toast, updateCanvasNodes])

  const refreshEquipmentForCanvas = useCallback(async (officeId = selectedOfficeId) => {
    const equipmentList = await fetchEquipment(officeId, true)
    if (viewMode === 'canvas') {
      updateCanvasNodes(equipmentList, officeId)
    }
    return equipmentList
  }, [fetchEquipment, selectedOfficeId, updateCanvasNodes, viewMode])

  const handleAutoLayout = useCallback(async () => {
    if (!selectedOfficeId || equipment.length === 0) return
    const officeEquipment = equipment.filter((item) => item.office.id === selectedOfficeId)
    const positions = calculateAutoLayout(officeEquipment)
    if (positions.size === 0) return
    previousLayoutRef.current = new Map(nodes.map((node) => [node.id, { ...node.position }]))
    setCanUndoLayout(true)
    if (reactFlowInstance) preservedViewport.current = reactFlowInstance.getViewport()
    setNodes((current) => current.map((node) => ({ ...node, position: positions.get(node.id) || node.position })))
    await Promise.all(Array.from(positions.entries()).map(([id, position]) =>
      fetch(`/api/networking/equipment/${id}/position`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ positionX: position.x, positionY: position.y }),
      }),
    ))
    setEquipment((current) => current.map((item) => {
      const position = positions.get(item.id)
      return position ? { ...item, positionX: position.x, positionY: position.y } : item
    }))
    reactFlowInstance?.fitView({ padding: 0.12, duration: 300 })
    toast.showSuccess('Network layout reorganized')
  }, [calculateAutoLayout, equipment, nodes, reactFlowInstance, selectedOfficeId, setNodes, toast])

  const handleUndoLayout = useCallback(async () => {
    const previous = previousLayoutRef.current
    if (!previous) return
    setNodes((current) => current.map((node) => ({ ...node, position: previous.get(node.id) || node.position })))
    await Promise.all(Array.from(previous.entries()).map(([id, position]) =>
      fetch(`/api/networking/equipment/${id}/position`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ positionX: position.x, positionY: position.y }) }),
    ))
    setEquipment((current) => current.map((item) => {
      const position = previous.get(item.id)
      return position ? { ...item, positionX: position.x, positionY: position.y } : item
    }))
    previousLayoutRef.current = null
    setCanUndoLayout(false)
    toast.showSuccess('Previous network layout restored')
  }, [setNodes, toast])

  // Listen for networking types, offices, and networking equipment changes
  useEffect(() => {
    const handleNetworkingTypesChange = () => {
      void fetchEquipmentTypes()
    }
    const handleOfficesChange = () => {
      void fetchOffices()
    }
    const handleNetworkingEquipmentChange = () => {
      void refreshEquipmentForCanvas()
      if (viewMode === 'canvas') {
        void fetchConnections()
      }
    }

    window.addEventListener('networkingTypesChanged', handleNetworkingTypesChange)
    window.addEventListener('officesChanged', handleOfficesChange)
    window.addEventListener('networkingEquipmentChanged', handleNetworkingEquipmentChange)

    return () => {
      window.removeEventListener('networkingTypesChanged', handleNetworkingTypesChange)
      window.removeEventListener('officesChanged', handleOfficesChange)
      window.removeEventListener('networkingEquipmentChanged', handleNetworkingEquipmentChange)
    }
  }, [fetchConnections, fetchEquipmentTypes, fetchOffices, refreshEquipmentForCanvas, viewMode])

  const saveNodePosition = useCallback(async (node: Node) => {
    try {
      await fetch(`/api/networking/equipment/${node.id}/position`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          positionX: node.position.x,
          positionY: node.position.y,
        }),
      })
      setEquipment((previous) => previous.map((item) => (
        item.id === node.id
          ? { ...item, positionX: node.position.x, positionY: node.position.y }
          : item
      )))
    } catch (error) {
      console.error('Failed to update position:', error)
    }
  }, [setEquipment])

  const onNodeDragStart = useCallback(() => {
    pauseCanvasAnimations()
    if (reactFlowInstance) {
      preservedViewport.current = reactFlowInstance.getViewport()
    }
  }, [pauseCanvasAnimations, reactFlowInstance])

  const onNodeDrag = useCallback(() => {
    if (reactFlowInstance) {
      preservedViewport.current = reactFlowInstance.getViewport()
    }
  }, [reactFlowInstance])

  const onNodeDragStop = useCallback((event: unknown, node: Node) => {
    if (reactFlowInstance) {
      preservedViewport.current = reactFlowInstance.getViewport()
    }
    void saveNodePosition(node)
    resumeCanvasAnimationsSoon()
  }, [reactFlowInstance, resumeCanvasAnimationsSoon, saveNodePosition])

  const handleMoveStart = useCallback(() => {
    pauseCanvasAnimations()
  }, [pauseCanvasAnimations])

  const handleMoveEnd = useCallback(() => {
    resumeCanvasAnimationsSoon()
  }, [resumeCanvasAnimationsSoon])

  // Cleanup animation resume timers on unmount.
  useEffect(() => {
    return () => {
      if (animationResumeTimeoutRef.current) {
        window.clearTimeout(animationResumeTimeoutRef.current)
        animationResumeTimeoutRef.current = null
      }
    }
  }, []) // eslint-disable-line react-doctor/exhaustive-deps

  // Track viewport changes to preserve them
  const onMove = useCallback((event: any, viewport: any) => {
    if (hasInitializedView.current && reactFlowInstance) {
      preservedViewport.current = viewport
    }
  }, [reactFlowInstance])

  const onConnect = useCallback(
    (params: Connection) => {
      if (!params.source || !params.target) return

      // Prevent self-connection
      if (params.source === params.target) {
        return
      }

      // Check if connection already exists
      const existingConnection = edges.find(
        (e) =>
          (e.source === params.source && e.target === params.target) ||
          (e.source === params.target && e.target === params.source)
      )
      if (existingConnection) {
        toast.showError('Connection already exists')
        return
      }

      if (reactFlowInstance) preservedViewport.current = reactFlowInstance.getViewport()
      setPendingConnection(params)
      setEditingConnection(null)
      setConnectionForm({ connectionType: 'Ethernet', fromPort: '', toPort: '' })
      setConnectionPanelOpen(true)
    },
    [edges, reactFlowInstance, toast]
  )

  const handleEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
    const connection = edge.data?.connection as NetworkingConnection | undefined
    if (!connection) return
    setPendingConnection(null)
    setEditingConnection(connection)
    setConnectionForm({ connectionType: connection.connectionType, fromPort: connection.fromPort || '', toPort: connection.toPort || '' })
    setConnectionPanelOpen(true)
  }, [])

  const saveConnection = useCallback(async () => {
    const source = pendingConnection?.source || editingConnection?.fromEquipmentId
    const target = pendingConnection?.target || editingConnection?.toEquipmentId
    if (!source || !target || !connectionForm.connectionType.trim()) return
    setSavingConnection(true)
    try {
      const response = await fetch(editingConnection ? `/api/networking/connections/${editingConnection.id}` : '/api/networking/connections', {
        method: editingConnection ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(!editingConnection ? { fromEquipmentId: source, toEquipmentId: target } : {}),
          ...(!editingConnection ? { sourceHandle: pendingConnection?.sourceHandle || null, targetHandle: pendingConnection?.targetHandle || null } : {}),
          connectionType: connectionForm.connectionType.trim(),
          fromPort: connectionForm.fromPort.trim() || null,
          toPort: connectionForm.toPort.trim() || null,
        }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to save connection')
      await fetchConnections()
      restorePreservedViewport()
      setConnectionPanelOpen(false)
      setPendingConnection(null)
      setEditingConnection(null)
      toast.showSuccess(editingConnection ? 'Connection updated' : 'Equipment connected')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to save connection')
    } finally {
      setSavingConnection(false)
    }
  }, [connectionForm, editingConnection, fetchConnections, pendingConnection, restorePreservedViewport, toast])

  const onEdgesDelete = useCallback(async (deletedEdges: Edge[]) => {
    const deleteResults = await Promise.all(
      deletedEdges.map((edge) =>
        fetch(`/api/networking/connections/${edge.id}`, {
          method: 'DELETE',
        })
          .then((res) => {
            if (res.ok) {
              return { ok: true, error: null }
            }
            return res.json()
              .then((data) => ({ ok: false, error: data.error || 'Failed to delete connection' }))
              .catch(() => ({ ok: false, error: 'Failed to delete connection' }))
          })
          .catch(() => ({ ok: false, error: 'Failed to delete connection' }))
      )
    )

    const failedDelete = deleteResults.find((result) => !result.ok)
    if (failedDelete) {
      toast.showError(failedDelete.error || 'Failed to delete connection')
    }

    if (deleteResults.some((result) => result.ok)) {
      toast.showSuccess(deleteResults.filter((result) => result.ok).length === 1 ? 'Connection deleted' : 'Connections deleted')
      const connRes = await fetch(`/api/networking/connections?officeId=${selectedOfficeId}`)
      if (connRes.ok) {
        const connData = await connRes.json()
        updateCanvasEdges(connData)
      }
    }
  }, [selectedOfficeId, updateCanvasEdges, toast])

  const handleAddEquipment = () => {
    if (!canManageOffice(selectedOfficeId)) {
      toast.showError('You do not have permission to add equipment for this office')
      return
    }
    setFormData({
      name: '',
      assetTagBase: '',
      assetTagSequence: '',
      typeId: '',
      officeId: selectedOfficeId,
      ipAddress: '',
      macAddress: '',
      model: '',
      serialNumber: '',
      room: '',
      rack: '',
      port: '',
      status: 'ACTIVE',
      notes: '',
    })
    setAddDialogOpen(true)
  }

  const handleEditEquipment = (eq: NetworkingEquipment) => {
    if (!canManageOffice(eq.office.id)) {
      toast.showError('You do not have permission to edit equipment for this office')
      return
    }
    editingEquipmentRef.current = eq
    const parsedAssetTag = eq.assetTag ? parseStandardAssetTag(eq.assetTag) : null
    setFormData({
      name: eq.name,
      assetTagBase: parsedAssetTag ? eq.assetTag!.slice(0, eq.assetTag!.lastIndexOf('-') + 1) : eq.assetTag || '',
      assetTagSequence: parsedAssetTag ? String(parsedAssetTag.sequence) : '',
      typeId: eq.type.id,
      officeId: eq.office.id,
      ipAddress: eq.ipAddress || '',
      macAddress: eq.macAddress || '',
      model: eq.model || '',
      serialNumber: eq.serialNumber || '',
      room: eq.room || '',
      rack: eq.rack || '',
      port: eq.port || '',
      status: (eq.status || 'ACTIVE') as 'ACTIVE' | 'INACTIVE',
      notes: eq.notes || '',
    })
    setEditDialogOpen(true)
  }

  // Removed handleConnectEquipment - connections are now done via drag from handles

  const handleDisconnectEquipment = async (equipment: NetworkingEquipment) => {
    if (!canManageOffice(equipment.office.id)) {
      toast.showError('You do not have permission to manage connections for this office')
      return
    }
    
    // The canvas edge state is the authoritative connection list for the current
    // office. It stays current even when the equipment payload was loaded earlier.
    const allConnections = edges.reduce<Array<{ id: string; from: string; to: string }>>((connections, edge) => {
      if (edge.source === equipment.id || edge.target === equipment.id) {
        connections.push({ id: edge.id, from: edge.source, to: edge.target })
      }
      return connections
    }, [])

    if (allConnections.length === 0) {
      toast.showError('No connections to disconnect')
      setContextMenu(null)
      return
    }

    if (allConnections.length === 1) {
      // Single connection - disconnect directly
      try {
        const res = await fetch(`/api/networking/connections/${allConnections[0].id}`, {
          method: 'DELETE',
        })
        if (res.ok) {
          // Remove edge from React Flow state immediately
          setEdges((eds) => eds.filter((e) => e.id !== allConnections[0].id))
          toast.showSuccess('Connection disconnected')
          fetchConnections()
          void refreshEquipmentForCanvas()
        } else {
          const data = await res.json()
          toast.showError(data.error || 'Failed to disconnect')
        }
      } catch (error) {
        toast.showError('Failed to disconnect')
      }
    } else {
      // Multiple connections - show selection dialog (for now, disconnect all)
      toast.showConfirm(`Disconnect all ${allConnections.length} connections?`, async () => {
        try {
          await Promise.all(
            allConnections.map(conn =>
              fetch(`/api/networking/connections/${conn.id}`, { method: 'DELETE' })
            )
          )
          // Remove all edges from React Flow state immediately
          const connectionIds = new Set(allConnections.map(c => c.id))
          setEdges((eds) => eds.filter((e) => !connectionIds.has(e.id)))
          toast.showSuccess('All connections disconnected')
          fetchConnections()
          void refreshEquipmentForCanvas()
        } catch (error) {
          toast.showError('Failed to disconnect some connections')
        }
      })
    }
    setContextMenu(null)
  }

  const handleDeleteEquipment = async (eq: NetworkingEquipment) => {
    if (!canManageOffice(eq.office.id)) {
      toast.showError('You do not have permission to delete equipment for this office')
      return
    }

    toast.showConfirm(`Are you sure you want to delete "${eq.name}"?`, async () => {
      try {
        const res = await fetch(`/api/networking/equipment/${eq.id}`, {
          method: 'DELETE',
        })

        if (res.ok) {
          toast.showSuccess('Equipment deleted successfully')
          void refreshEquipmentForCanvas()
          if (viewMode === 'canvas') {
            fetchConnections()
          }
          // Dispatch event to notify other components
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('networkingEquipmentChanged'))
          }
        } else {
          const data = await res.json()
          toast.showError(data.error || 'Failed to delete equipment')
        }
      } catch (error) {
        toast.showError('Failed to delete equipment')
      }
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!canManageOffice(formData.officeId)) {
      toast.showError('You do not have permission to add equipment for this office')
      return
    }

    // Preserve viewport before updating equipment
    if (viewMode === 'canvas' && reactFlowInstance && hasInitializedView.current) {
      preservedViewport.current = reactFlowInstance.getViewport()
    }

    try {
      const editingEquipment = editingEquipmentRef.current
      const url = editingEquipment
        ? `/api/networking/equipment/${editingEquipment.id}`
        : '/api/networking/equipment'
      const method = editingEquipment ? 'PUT' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          typeId: formData.typeId,
          officeId: formData.officeId,
          ipAddress: formData.ipAddress || null,
          macAddress: formData.macAddress || null,
          model: formData.model || null,
          serialNumber: formData.serialNumber || null,
          room: formData.room || null,
          rack: formData.rack || null,
          port: formData.port || null,
          status: formData.status,
          notes: formData.notes || null,
          ...(editingEquipment && formData.assetTagSequence
            ? { assetTagSequence: Number(formData.assetTagSequence) }
            : {}),
        }),
      })

      if (res.ok) {
        toast.showSuccess(
          editingEquipment ? 'Equipment updated successfully' : 'Equipment added successfully'
        )
        setAddDialogOpen(false)
        setEditDialogOpen(false)
        editingEquipmentRef.current = null
        void refreshEquipmentForCanvas()
        if (viewMode === 'canvas') {
          fetchConnections()
        }
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('networkingEquipmentChanged'))
        }
      } else {
        const data = await res.json()
        toast.showError(data.error || 'Failed to save equipment')
      }
    } catch (error) {
      toast.showError('Failed to save equipment')
    }
  }

  const handleNodeContextMenu = (event: React.MouseEvent, node: Node) => {
    event.preventDefault()
    const eq = equipment.find((e) => e.id === node.id)
    if (eq) {
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        equipment: eq,
      })
    }
  }

  const handleDeleteConnection = async (edge: Edge) => {
    try {
      const res = await fetch(
        `/api/networking/connections?fromEquipmentId=${edge.source}&toEquipmentId=${edge.target}`,
        {
          method: 'DELETE',
        }
      )

      if (res.ok) {
        setEdges((eds) => eds.filter((e) => e.id !== edge.id))
        void refreshEquipmentForCanvas()
      } else {
        const data = await res.json()
        toast.showError(data.error || 'Failed to delete connection')
      }
    } catch (error) {
      toast.showError('Failed to delete connection')
    }
  }

  const filteredEquipment = useMemo(() => {
    // Ensure equipment is always an array
    if (!Array.isArray(equipment)) {
      return []
    }
    const liveSearch = searchQuery.trim().toLowerCase()
    return equipment
      .filter((eq) => {
        if (liveSearch) {
          const searchable = [
            eq.assetTag,
            eq.name,
            eq.ipAddress,
            eq.macAddress,
            eq.model,
            eq.serialNumber,
          ].join(' ').toLowerCase()
          if (!searchable.includes(liveSearch)) return false
        }
        return (
          matchesNetworkingFilter(eq.name, networkingFilters.device) &&
          matchesNetworkingFilter(eq.type.name, networkingFilters.type) &&
          matchesNetworkingFilter(eq.office.name, networkingFilters.office)
        )
      })
      .sort((a, b) => {
        const values: Record<NetworkingSortKey, [string | number, string | number]> = {
          name: [a.name, b.name],
          type: [a.type.name, b.type.name],
          office: [a.office.name, b.office.name],
          ip: [a.ipAddress || '', b.ipAddress || ''],
          model: [a.model || '', b.model || ''],
          status: [a.status, b.status],
        }
        const [aValue, bValue] = values[sortKey]
        const comparison = typeof aValue === 'number' && typeof bValue === 'number'
          ? aValue - bValue
          : String(aValue).localeCompare(String(bValue))
        return sortDirection === 'asc' ? comparison : -comparison
      })
  }, [equipment, networkingFilters, searchQuery, sortDirection, sortKey])

  const networkingFilterOptions = useMemo(() => {
    const devicesSet = new Set<string>()
    const typesSet = new Set<string>()
    const officesSet = new Set<string>()

    for (const eq of equipment) {
      devicesSet.add(eq.name)
      typesSet.add(eq.type.name)
      officesSet.add(eq.office.name)
    }

    const sorted = (values: Set<string>) => Array.from(values).filter(Boolean).sort((a, b) => a.localeCompare(b))
    return {
      devices: sorted(devicesSet),
      types: sorted(typesSet),
      offices: sorted(officesSet),
    }
  }, [equipment])

  const networkingTotalPages = Math.max(1, Math.ceil(filteredEquipment.length / NETWORKING_PAGE_SIZE))
  const activeNetworkingPage = Math.min(currentPage, networkingTotalPages)
  const paginatedNetworkingEquipment = filteredEquipment.slice((activeNetworkingPage - 1) * NETWORKING_PAGE_SIZE, activeNetworkingPage * NETWORKING_PAGE_SIZE)

  const handleNetworkingSort = (nextSortKey: NetworkingSortKey) => {
    setCurrentPage(1)
    if (sortKey === nextSortKey) {
      setSortDirection((direction) => (direction === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(nextSortKey)
    setSortDirection('asc')
  }

  const getNetworkingSortIndicator = (key: NetworkingSortKey) => {
    if (sortKey !== key) return ''
    return sortDirection === 'asc' ? ' ↑' : ' ↓'
  }

  const setNetworkingFilter = (key: keyof NetworkingFilters, value: string) => {
    setCurrentPage(1)
    setNetworkingFilters((filters) => ({ ...filters, [key]: value }))
    if (key === 'office') {
      const officeId = offices.find((office) => office.name === value)?.id || ''
      setSelectedOfficeId(officeId)
    }
  }

  const networkingSummary = useMemo(() => {
    const list = Array.isArray(equipment) ? equipment : []
    return {
      total: list.length,
      active: list.filter((eq) => eq.status === 'ACTIVE').length,
      inactive: list.filter((eq) => eq.status !== 'ACTIVE').length,
      connections: list.reduce((sum, eq) => sum + eq.connectionsFrom.length + eq.connectionsTo.length, 0),
    }
  }, [equipment])

  // Close context menu on outside interaction or Escape, including events handled by React Flow.
  useEffect(() => {
    const handleClickOutside = (event: PointerEvent) => {
      if (contextMenuRef.current && event.target && !contextMenuRef.current.contains(event.target as Element)) {
        setContextMenu(null)
      }
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setContextMenu(null)
    }

    if (contextMenu) {
      document.addEventListener('pointerdown', handleClickOutside, true)
      document.addEventListener('keydown', handleEscape)
      return () => {
        document.removeEventListener('pointerdown', handleClickOutside, true)
        document.removeEventListener('keydown', handleEscape)
      }
    }
  }, [contextMenu])

  return (
    <>
      {viewMode === 'canvas' && selectedOfficeId ? (
        // Full-page canvas view
        <div className="fixed inset-x-0 bottom-0 top-16 z-20 overflow-hidden bg-background transition-[left] duration-200 lg:left-[var(--ui-sidebar-current-width)]">
          <div className="absolute left-0 right-0 top-0 z-10 flex flex-col gap-3 border-b border-border/80 bg-card/95 px-4 py-3 shadow-sm backdrop-blur md:flex-row md:items-center md:justify-between md:px-6">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
                <Network className="h-4 w-4" weight="duotone" />
              </div>
              <div>
                <h1 className="text-base font-semibold">Network canvas</h1>
                <p className="text-xs text-muted-foreground">
                  {networkingSummary.total} nodes, {networkingSummary.connections} links
                </p>
              </div>
              <Label htmlFor="office-canvas" className="sr-only">Office</Label>
              <Select
                id="office-canvas"
                value={selectedOfficeId}
                onChange={(e) => handleOfficeChange(e.target.value)}
                className="w-full sm:w-56"
              >
                <option value="">Select office</option>
                {offices.map((office) => (
                  <option key={office.id} value={office.id}>
                    {office.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => handleViewModeChange('table')}
                variant="outline"
                size="sm"
              >
                <List className="h-4 w-4 mr-2" />
                Table View
              </Button>
              <Button
                onClick={handleAddEquipment}
                disabled={!canManage && !canManageOffice(selectedOfficeId)}
                size="sm"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add Equipment
              </Button>
              <Button
                onClick={() => setManageTypesDialogOpen(true)}
                variant="outline"
                size="sm"
              >
                <Settings className="h-4 w-4 mr-2" />
                Manage Types
              </Button>
              <Button variant="outline" size="sm" onClick={() => void handleAutoLayout()}>
                <LayoutGrid className="mr-2 h-4 w-4" />
                Auto Layout
              </Button>
              {canUndoLayout ? <Button variant="outline" size="sm" onClick={() => void handleUndoLayout()}><ArrowCounterClockwise className="mr-2 h-4 w-4" />Undo Layout</Button> : null}
            </div>
          </div>
          
          {/* Canvas */}
          <div className="absolute inset-0 top-[88px] overflow-hidden md:top-[65px]">
            {loading ? (
              <div className="flex items-center justify-center h-full">
                <div className="text-center text-muted-foreground">
                  <Network className="h-12 w-12 mx-auto mb-3 opacity-50" />
                  <p className="text-sm">Loading network diagram...</p>
                </div>
              </div>
            ) : (
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onEdgeClick={handleEdgeClick}
                onNodeDragStart={onNodeDragStart}
                onNodeDrag={onNodeDrag}
                onNodeDragStop={onNodeDragStop}
                onNodeContextMenu={handleNodeContextMenu}
                onEdgesDelete={onEdgesDelete}
                onInit={setReactFlowInstance}
                onMoveStart={handleMoveStart}
                onMove={onMove}
                onMoveEnd={handleMoveEnd}
                nodeTypes={nodeTypesMemo}
                edgeTypes={edgeTypesMemo}
                connectionMode={ConnectionMode.Loose}
                defaultViewport={{ x: 0, y: 0, zoom: 0.75 }}
                minZoom={0.1}
                maxZoom={2}
                zoomOnScroll={true}
                zoomOnPinch={true}
                zoomOnDoubleClick={true}
                panOnScroll={false}
                panOnDrag={true}
                deleteKeyCode="Delete"
                proOptions={{ hideAttribution: true }}
              >
                <Background />
                <Controls />
              </ReactFlow>
            )}
            {contextMenu && (
              <div
                ref={contextMenuRef}
                className="fixed z-50 min-w-44 rounded-md border border-border/80 bg-popover p-1 shadow-lg"
                style={{ left: contextMenu.x, top: contextMenu.y }}
              >
                <div>
                  {contextMenu.equipment && canManageOffice(contextMenu.equipment.office.id) && (
                    <>
                      {edges.some((edge) => edge.source === contextMenu.equipment?.id || edge.target === contextMenu.equipment?.id) && (
                        <button type="button"
                          className="flex w-full items-center rounded px-3 py-2 text-left text-sm text-foreground hover:bg-muted"
                          onClick={() => {
                            handleDisconnectEquipment(contextMenu.equipment!)
                          }}
                        >
                          <X className="mr-2 h-4 w-4" />
                          Disconnect
                        </button>
                      )}
                      <div className="my-1 border-t border-border" />
                      <button type="button"
                        className="flex w-full items-center rounded px-3 py-2 text-left text-sm text-foreground hover:bg-muted"
                        onClick={() => {
                          handleEditEquipment(contextMenu.equipment!)
                          setContextMenu(null)
                        }}
                      >
                        <Edit className="mr-2 h-4 w-4" />
                        Edit
                      </button>
                      <button type="button"
                        className="flex w-full items-center rounded px-3 py-2 text-left text-sm text-destructive hover:bg-destructive/10"
                        onClick={() => {
                          handleDeleteEquipment(contextMenu.equipment!)
                          setContextMenu(null)
                        }}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </button>
                      <div className="my-1 border-t border-border" />
                      <button
                        type="button"
                        className="flex w-full items-center rounded px-3 py-2 text-left text-sm text-foreground hover:bg-muted"
                        onClick={() => setContextMenu(null)}
                      >
                        <X className="mr-2 h-4 w-4" />
                        Close
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="w-full space-y-5 md:space-y-6">
          <div className="border-b border-border/70 pb-4">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
                  <Network className="h-5 w-5" weight="duotone" />
                </div>
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight">Network infrastructure</h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Office topology, IP inventory, and device ownership.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => handleViewModeChange('canvas')}
                variant="outline"
                disabled={!selectedOfficeId}
              >
                <LayoutGrid className="h-4 w-4 mr-2" />
                Canvas View
              </Button>
              <Button
                onClick={handleAddEquipment}
                disabled={!canManage && (!selectedOfficeId || !canManageOffice(selectedOfficeId))}
              >
                <Plus className="h-4 w-4 mr-2" />
                Add Equipment
              </Button>
              <Button
                onClick={() => setManageTypesDialogOpen(true)}
                variant="outline"
              >
                <Settings className="h-4 w-4 mr-2" />
                Manage Types
              </Button>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2">
              <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Devices</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">{networkingSummary.total}</div>
            </div>
            <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2">
              <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Active</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">{networkingSummary.active}</div>
            </div>
            <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2">
              <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Inactive</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">{networkingSummary.inactive}</div>
            </div>
            <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2">
              <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Connections</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">{networkingSummary.connections}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 border-y border-border/70 bg-background py-3 md:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-2">
                  <Label htmlFor="networking-search">Search</Label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="networking-search"
                      value={searchQuery}
                      onChange={(event) => {
                        setCurrentPage(1)
                        setSearchQuery(event.target.value)
                      }}
                      className="pl-9"
                      placeholder={searchPlaceholder('networking')}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="networking-device-filter">Device</Label>
                  <FilterDropdown
                    ariaLabel="Filter networking by device"
                    value={networkingFilters.device}
                    onChange={(value) => setNetworkingFilter('device', value)}
                    options={[{ value: '', label: 'All devices' }, ...networkingFilterOptions.devices.map((value) => ({ value, label: value }))]}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="networking-type-filter">Type</Label>
                  <FilterDropdown
                    ariaLabel="Filter networking by type"
                    value={networkingFilters.type}
                    onChange={(value) => setNetworkingFilter('type', value)}
                    options={[{ value: '', label: 'All types' }, ...networkingFilterOptions.types.map((value) => ({ value, label: value }))]}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="networking-office-filter">Office</Label>
                  <FilterDropdown
                    ariaLabel="Filter networking by office"
                    value={networkingFilters.office}
                    onChange={(value) => setNetworkingFilter('office', value)}
                    options={[{ value: '', label: 'All offices' }, ...networkingFilterOptions.offices.map((value) => ({ value, label: value }))]}
                  />
                </div>
              </div>

          <div className="space-y-3">
          <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
            <h2 className="text-base font-semibold">Networking equipment</h2>
            <p className="text-sm text-muted-foreground">
              {filteredEquipment.length} equipment item{filteredEquipment.length !== 1 ? 's' : ''} found
            </p>
          </div>
          <div>
            {loading ? (
              <div className="text-center py-12 text-muted-foreground">
                <Network className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">Loading equipment...</p>
              </div>
            ) : filteredEquipment.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <Network className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">No equipment found</p>
              </div>
            ) : (
              <>
              <div className="space-y-3 md:hidden">
                {paginatedNetworkingEquipment.map((eq) => {
                  return (
                    <div
                      key={`${eq.id}-mobile`}
                      className="w-full rounded-lg border border-border/80 bg-card p-3 text-left shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="text-sm font-semibold">{eq.name}</span>
                            <CopyButton text={eq.name} variant="ghost" size="icon" className="h-6 w-6 shrink-0 opacity-60 hover:opacity-100" />
                          </div>
                          <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border/70 bg-muted text-sm">
                              {eq.type.icon || '-'}
                            </span>
                            <span className="truncate">{eq.type.name}</span>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{eq.status}</span>
                      </div>
                      <div className="mt-3 grid gap-2 border-t border-border/70 pt-3 text-xs">
                        <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
                          <span className="text-muted-foreground">Asset tag</span>
                          <div className="flex min-w-0 items-center gap-1.5 font-medium tabular-nums">
                            <span className="truncate">{eq.assetTag || '-'}</span>
                            {eq.assetTag && <CopyButton text={eq.assetTag} variant="ghost" size="icon" className="h-5 w-5 shrink-0 opacity-60 hover:opacity-100" />}
                          </div>
                        </div>
                        <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
                          <span className="text-muted-foreground">IP address</span>
                          <div className="flex min-w-0 items-center gap-1.5 font-medium tabular-nums">
                            <span className="truncate">{eq.ipAddress || '-'}</span>
                            {eq.ipAddress && <CopyButton text={eq.ipAddress} variant="ghost" size="icon" className="h-5 w-5 shrink-0 opacity-60 hover:opacity-100" />}
                          </div>
                        </div>
                        <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
                          <span className="text-muted-foreground">MAC</span>
                          <div className="flex min-w-0 items-center gap-1.5 tabular-nums">
                            <span className="truncate">{eq.macAddress || '-'}</span>
                            {eq.macAddress && <CopyButton text={eq.macAddress} variant="ghost" size="icon" className="h-5 w-5 shrink-0 opacity-60 hover:opacity-100" />}
                          </div>
                        </div>
                        <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
                          <span className="text-muted-foreground">Model</span>
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate">{eq.model || '-'}</span>
                            {eq.model && <CopyButton text={eq.model} variant="ghost" size="icon" className="h-5 w-5 shrink-0 opacity-60 hover:opacity-100" />}
                          </div>
                        </div>
                        <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
                          <span className="text-muted-foreground">Serial</span>
                          <div className="flex min-w-0 items-center gap-1.5 tabular-nums">
                            <span className="truncate">{eq.serialNumber || '-'}</span>
                            {eq.serialNumber && <CopyButton text={eq.serialNumber} variant="ghost" size="icon" className="h-5 w-5 shrink-0 opacity-60 hover:opacity-100" />}
                          </div>
                        </div>
                        <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
                          <span className="text-muted-foreground">Office</span>
                          <span className="font-medium">{eq.office.name}</span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="hidden overflow-x-auto border-y border-border/80 md:block">
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="w-[10%] text-xs font-medium">Asset Tag</TableHead>
                      <TableHead className="w-[14%]">
                        <button type="button" onClick={() => handleNetworkingSort('name')} className="text-xs font-medium">
                          Device{getNetworkingSortIndicator('name')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[15%]">
                        <button type="button" onClick={() => handleNetworkingSort('type')} className="text-xs font-medium">
                          Type{getNetworkingSortIndicator('type')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[16%]">
                        <button type="button" onClick={() => handleNetworkingSort('ip')} className="text-xs font-medium">
                          Network{getNetworkingSortIndicator('ip')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[17%]">
                        <button type="button" onClick={() => handleNetworkingSort('model')} className="text-xs font-medium">
                          Hardware{getNetworkingSortIndicator('model')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[20%]">
                        <button type="button" onClick={() => handleNetworkingSort('office')} className="text-xs font-medium">
                          Office{getNetworkingSortIndicator('office')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[8%] text-xs font-medium">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedNetworkingEquipment.map((eq) => (
                      <TableRow key={eq.id}>
                        <TableCell>
                          <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs">
                            <span className="truncate">{eq.assetTag || '-'}</span>
                            {eq.assetTag && <CopyButton text={eq.assetTag} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />}
                          </div>
                        </TableCell>
                        <TableCell className="font-medium">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate">{eq.name}</span>
                            <CopyButton text={eq.name} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border/70 bg-muted text-sm">{eq.type.icon}</span>
                            <span className="truncate text-sm">{eq.type.name}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 text-sm tabular-nums">
                              <span className="truncate">{eq.ipAddress || '-'}</span>
                              {eq.ipAddress && (
                                <CopyButton text={eq.ipAddress} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                              <span className="truncate">{eq.macAddress || '-'}</span>
                              {eq.macAddress && (
                                <CopyButton text={eq.macAddress} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 text-sm">
                              <span className="truncate">{eq.model || '-'}</span>
                              {eq.model && (
                                <CopyButton text={eq.model} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                              <span className="truncate">{eq.serialNumber || '-'}</span>
                              {eq.serialNumber && (
                                <CopyButton text={eq.serialNumber} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="truncate text-sm text-muted-foreground">{eq.office.name}</TableCell>
                        <TableCell>
                          {canManageOffice(eq.office.id) && (
                            <div className="flex justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Edit ${eq.name}`}
                                onClick={() => handleEditEquipment(eq)}
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete ${eq.name}`}
                                onClick={() => handleDeleteEquipment(eq)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <SharedPagination page={activeNetworkingPage} pageCount={networkingTotalPages} pageSize={NETWORKING_PAGE_SIZE} totalItems={filteredEquipment.length} itemLabel="networking devices" onPageChange={setCurrentPage} className="mt-4" />
              </>
            )}
          </div>
        </div>
        </div>
      )}

      <DetailSidePanel
        open={addDialogOpen || editDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setAddDialogOpen(false)
            setEditDialogOpen(false)
            editingEquipmentRef.current = null
          }
        }}
        title={editDialogOpen ? 'Edit Equipment' : 'Add Equipment'}
        description={editDialogOpen ? 'Update networking equipment information' : 'Add new networking equipment to the inventory'}
        size="standard"
      >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label htmlFor="name">Equipment Name *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
              />
            </div>
            <div>
              <Label htmlFor="type">Equipment Type *</Label>
              <Select
                id="type"
                value={formData.typeId}
                onChange={(e) => setFormData({ ...formData, typeId: e.target.value })}
                required
              >
                <option value="">Select type</option>
                {equipmentTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.icon} {type.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="md:col-span-2">
              <Label htmlFor="office">Office *</Label>
              <Select
                id="office"
                value={formData.officeId}
                onChange={(e) => setFormData({ ...formData, officeId: e.target.value })}
                required
              >
                <option value="">Select office</option>
                {offices.map((office) => (
                  <option key={office.id} value={office.id}>
                    {office.name}
                  </option>
                ))}
              </Select>
            </div>
            </div>
            {editDialogOpen && formData.assetTagBase ? (
              <div className="space-y-2">
                <AssetTagLabel />
                <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-2">
                  <Input value={formData.assetTagBase} disabled className="font-mono" aria-label="Locked asset-tag prefix and codes" />
                  <Input
                    id="assetTagSequence"
                    type="number"
                    min="1"
                    max="999999"
                    value={formData.assetTagSequence}
                    onChange={(event) => setFormData({ ...formData, assetTagSequence: event.target.value })}
                    disabled={!formData.assetTagSequence}
                    className="font-mono"
                    aria-label="Editable asset-tag sequence"
                  />
                </div>
              </div>
            ) : !editDialogOpen ? (
              <div className="space-y-2">
                <AssetTagLabel />
                <Input value="" readOnly placeholder="Generated automatically when saved" className="font-mono" />
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {networkingFields.ipAddress ? <div>
                <Label htmlFor="ipAddress">IP Address</Label>
                <Input
                  id="ipAddress"
                  value={formData.ipAddress}
                  onChange={(e) => setFormData({ ...formData, ipAddress: e.target.value })}
                  placeholder="192.168.1.1"
                />
              </div> : null}
              {networkingFields.macAddress ? <div>
                <Label htmlFor="macAddress">MAC Address</Label>
                <Input
                  id="macAddress"
                  value={formData.macAddress}
                  onChange={(e) => setFormData({ ...formData, macAddress: e.target.value })}
                  placeholder="00:11:22:33:44:55"
                />
              </div> : null}
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {networkingFields.model ? <div>
                <Label htmlFor="model">Model</Label>
                <Input
                  id="model"
                  value={formData.model}
                  onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                />
              </div> : null}
              {networkingFields.serialNumber ? <div>
                <Label htmlFor="serialNumber">Serial Number</Label>
                <Input
                  id="serialNumber"
                  value={formData.serialNumber}
                  onChange={(e) => setFormData({ ...formData, serialNumber: e.target.value })}
                />
              </div> : null}
            </div>
            {(networkingFields.room || networkingFields.rack || networkingFields.port) ? <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {networkingFields.room ? <div><Label htmlFor="room">Room</Label><Input id="room" value={formData.room} onChange={(e) => setFormData({ ...formData, room: e.target.value })} placeholder="Server room" /></div> : null}
              {networkingFields.rack ? <div><Label htmlFor="rack">Rack</Label><Input id="rack" value={formData.rack} onChange={(e) => setFormData({ ...formData, rack: e.target.value })} placeholder="Rack A" /></div> : null}
              {networkingFields.port ? <div><Label htmlFor="port">Management port</Label><Input id="port" value={formData.port} onChange={(e) => setFormData({ ...formData, port: e.target.value })} placeholder="Gi1/0/1" /></div> : null}
            </div> : null}
            {networkingFields.status ? <div>
              <Label htmlFor="status">Status</Label>
              <Select
                id="status"
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value as 'ACTIVE' | 'INACTIVE' })}
              >
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </Select>
            </div> : null}
            {networkingFields.notes ? <div>
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows={3}
                className="resize-y"
              />
            </div> : null}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAddDialogOpen(false)
                  setEditDialogOpen(false)
                  editingEquipmentRef.current = null
                }}
              >
                Cancel
              </Button>
              <Button type="submit">{editDialogOpen ? 'Update' : 'Add'} Equipment</Button>
            </div>
          </form>
      </DetailSidePanel>

      <DetailSidePanel
        open={connectionPanelOpen}
        onOpenChange={(open) => {
          setConnectionPanelOpen(open)
          if (!open) {
            setPendingConnection(null)
            setEditingConnection(null)
          }
        }}
        title={editingConnection ? 'Edit Connection' : 'Connect Equipment'}
        description="Document only the connection details that matter for this network."
        size="compact"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-border/80 bg-muted/25 p-3 text-sm">
            <span className="font-medium">{equipment.find((item) => item.id === (pendingConnection?.source || editingConnection?.fromEquipmentId))?.name || 'Source'}</span>
            <span className="mx-2 text-muted-foreground">→</span>
            <span className="font-medium">{equipment.find((item) => item.id === (pendingConnection?.target || editingConnection?.toEquipmentId))?.name || 'Destination'}</span>
          </div>
          <div className="space-y-2">
            <Label>Connection type</Label>
            <FilterDropdown ariaLabel="Select connection type" value={connectionForm.connectionType} onChange={(value) => setConnectionForm((current) => ({ ...current, connectionType: value }))} options={CONNECTION_TYPE_OPTIONS.map((value) => ({ value, label: value }))} />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="network-source-port">Source port</Label><Input id="network-source-port" value={connectionForm.fromPort} onChange={(event) => setConnectionForm((current) => ({ ...current, fromPort: event.target.value }))} placeholder="Gi1/0/1" /></div>
            <div className="space-y-2"><Label htmlFor="network-destination-port">Destination port</Label><Input id="network-destination-port" value={connectionForm.toPort} onChange={(event) => setConnectionForm((current) => ({ ...current, toPort: event.target.value }))} placeholder="WAN1" /></div>
          </div>
          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button variant="outline" onClick={() => setConnectionPanelOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveConnection()} disabled={savingConnection || !connectionForm.connectionType.trim()}>{savingConnection ? 'Saving…' : 'Save Connection'}</Button>
          </div>
        </div>
      </DetailSidePanel>

      {/* Add/Edit Type Dialog */}
      <Dialog open={addTypeDialogOpen || editTypeDialogOpen} onOpenChange={(open) => {
        if (!open) {
          setAddTypeDialogOpen(false)
          setEditTypeDialogOpen(false)
          setEditingType(null)
          setNewTypeName('')
          setSelectedIcon('')
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingType ? 'Edit Equipment Type' : 'Add Equipment Type'}</DialogTitle>
            <DialogDescription>
              {editingType ? 'Update the networking equipment type' : 'Create a new networking equipment type'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="typeName">Type Name *</Label>
              <Input
                id="typeName"
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                placeholder="e.g., Gateway, Hub, Repeater"
              />
            </div>
            <div>
              <Label>Icon (Optional)</Label>
              <div className="grid grid-cols-8 gap-2 mt-2 p-4 border rounded-lg max-h-64 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => setSelectedIcon('')}
                  className={`p-3 border rounded hover:bg-accent transition-colors ${
                    selectedIcon === '' ? 'border-primary bg-primary/10' : ''
                  }`}
                  title="No icon"
                  aria-label="No icon"
                >
                  <X className="h-5 w-5 mx-auto" />
                </button>
                {networkingIcons.map((iconItem) => {
                  const IconComponent = iconItem.icon
                  return (
                    <button
                      key={iconItem.name}
                      type="button"
                      aria-label={iconItem.name}
                      onClick={() => setSelectedIcon(iconItem.value)}
                      className={`p-3 border rounded hover:bg-accent transition-colors flex flex-col items-center gap-1 ${
                        selectedIcon === iconItem.value ? 'border-primary bg-primary/10' : ''
                      }`}
                      title={iconItem.name}
                    >
                      <span className="text-xl">{iconItem.value}</span>
                      <IconComponent className="h-4 w-4 text-muted-foreground" />
                    </button>
                  )
                })}
              </div>
              {selectedIcon && (
                <div className="mt-2 text-sm text-muted-foreground">
                  Selected: <span className="text-lg">{selectedIcon}</span>
                </div>
              )}
            </div>
            <div className="flex justify-between items-center">
              {editingType && (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => handleDeleteType(editingType.id)}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </Button>
              )}
              <div className="flex justify-end gap-2 ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setAddTypeDialogOpen(false)
                    setEditTypeDialogOpen(false)
                    setEditingType(null)
                    setNewTypeName('')
                    setSelectedIcon('')
                  }}
                >
                  Cancel
                </Button>
                <Button 
                  onClick={editingType ? handleUpdateType : handleAddType} 
                  disabled={!newTypeName.trim()}
                >
                  {editingType ? 'Update' : 'Add'} Type
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Manage Types Dialog */}
      <Dialog open={manageTypesDialogOpen} onOpenChange={setManageTypesDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Manage Equipment Types</DialogTitle>
            <DialogDescription>
              Create, edit, or delete networking equipment types
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {/* Add New Type Button */}
            <div className="flex justify-end">
              <Button
                onClick={() => {
                  setEditingType(null)
                  setNewTypeName('')
                  setSelectedIcon('')
                  setAddTypeDialogOpen(true)
                  setManageTypesDialogOpen(false)
                }}
                size="sm"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add New Type
              </Button>
            </div>

            {/* Types List */}
            {equipmentTypes.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Network className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">No equipment types found</p>
                <p className="text-xs mt-1">Create your first equipment type to get started</p>
              </div>
            ) : (
              <div className="space-y-2">
                {equipmentTypes.map((type) => (
                  <div
                    key={type.id}
                    className="flex items-center justify-between p-3 border rounded-lg hover:bg-accent/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">{type.icon || '📡'}</span>
                      <div>
                        <div className="font-medium">{type.name}</div>
                        <div className="text-xs text-muted-foreground">ID: {type.id}</div>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Edit ${type.name}`}
                        onClick={() => {
                          setEditingType(type)
                          setNewTypeName(type.name)
                          setSelectedIcon(type.icon || '')
                          setEditTypeDialogOpen(true)
                          setManageTypesDialogOpen(false)
                        }}
                      >
                        <Edit className="h-4 w-4 mr-1" />
                        Edit
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        aria-label={`Delete ${type.name}`}
                        onClick={() => {
                          handleDeleteType(type.id)
                        }}
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default function NetworkingPage() {
  return useNetworkingPage()
}
