'use client'

import {
  Battery,
  BriefcaseBusiness,
  Building2,
  Camera,
  Cable,
  Cloud,
  Code2,
  Cpu,
  HardDrive,
  Headphones,
  Keyboard,
  KeyRound,
  Laptop,
  MemoryStick,
  Monitor,
  Mic,
  Mouse,
  Package,
  Paintbrush,
  Printer,
  Router,
  ScanLine,
  Server,
  ShieldCheck,
  Smartphone,
  Speaker,
  Sparkles,
  Tag,
  Tablet,
  ToolCase,
  Usb,
  Users,
  Video,
  Watch,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { DEFAULT_CATEGORY_ICON_KEY, defaultCategoryIconKey, type CategoryIconPayload } from '@/lib/category-icons'

const ICONS: Record<string, LucideIcon> = {
  package: Package,
  laptop: Laptop,
  monitor: Monitor,
  phone: Smartphone,
  tablet: Tablet,
  desktop: Monitor,
  keyboard: Keyboard,
  headset: Headphones,
  webcam: Video,
  shield: ShieldCheck,
  bag: BriefcaseBusiness,
  battery: Battery,
  cable: Cable,
  tag: Tag,
  printer: Printer,
  scanner: ScanLine,
  camera: Camera,
  microphone: Mic,
  speaker: Speaker,
  mouse: Mouse,
  usb: Usb,
  router: Router,
  network: Cable,
  server: Server,
  wifi: Wifi,
  watch: Watch,
  tool: ToolCase,
  memory: MemoryStick,
  cpu: Cpu,
  storage: HardDrive,
  gpu: Cpu,
  key: KeyRound,
  users: Users,
  code: Code2,
  paint: Paintbrush,
  cloud: Cloud,
  sparkle: Sparkles,
  building: Building2,
  power: Zap,
}

type NamedCategoryIconPayload = CategoryIconPayload & {
  name?: string | null
}

export function CategoryIcon({
  icon,
  fallbackName,
  className,
  iconClassName,
}: {
  icon?: CategoryIconPayload | null
  fallbackName?: string | null
  className?: string
  iconClassName?: string
}) {
  if (icon?.iconType === 'CUSTOM_SVG' && icon.iconSvg) {
    return (
      <span
        className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/35 text-foreground [&_svg]:h-4 [&_svg]:w-4', className)}
        dangerouslySetInnerHTML={{ __html: icon.iconSvg }}
      />
    )
  }

  const namedIcon = icon as NamedCategoryIconPayload | null | undefined
  const iconKey = icon?.iconKey || defaultCategoryIconKey(namedIcon?.name || fallbackName) || DEFAULT_CATEGORY_ICON_KEY
  const Icon = ICONS[iconKey] || Package
  return (
    <span className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/35 text-muted-foreground', className)}>
      <Icon className={cn('h-4 w-4', iconClassName)} />
    </span>
  )
}
