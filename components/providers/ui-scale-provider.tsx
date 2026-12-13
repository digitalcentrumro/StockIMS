'use client'

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { DEFAULT_UI_SCALE_SETTINGS, UI_SCALE_LIMITS, type UiScaleSettings } from './ui-scale-settings'
import { UiScaleContext } from './ui-scale-context'

const STORAGE_KEY = 'stockims-ui-scale-settings-v2'
const LEGACY_DEFAULT_UI_SCALE_SETTINGS: UiScaleSettings = {
  mode: 'manual',
  overallScale: 0.95,
  sidebarWidth: 272,
  collapsedSidebarWidth: 78,
  sidebarMenuHeight: 34,
  mainPadding: 12,
  panelScale: 0.85,
}

type UiScaleNumberKey = Exclude<keyof UiScaleSettings, 'mode'>

function clampSetting<K extends UiScaleNumberKey>(key: K, value: number) {
  const limit = UI_SCALE_LIMITS[key]
  return Math.min(limit.max, Math.max(limit.min, value))
}

function normalizeSettings(value: unknown, fallbackMode: UiScaleSettings['mode'] = 'manual'): UiScaleSettings {
  const source = typeof value === 'object' && value !== null ? value as Partial<UiScaleSettings> : {}
  const mode = source.mode === 'auto' || source.mode === 'manual' ? source.mode : fallbackMode

  return {
    mode,
    overallScale: clampSetting('overallScale', Number(source.overallScale ?? DEFAULT_UI_SCALE_SETTINGS.overallScale)),
    sidebarWidth: clampSetting('sidebarWidth', Number(source.sidebarWidth ?? DEFAULT_UI_SCALE_SETTINGS.sidebarWidth)),
    collapsedSidebarWidth: clampSetting(
      'collapsedSidebarWidth',
      Number(source.collapsedSidebarWidth ?? DEFAULT_UI_SCALE_SETTINGS.collapsedSidebarWidth)
    ),
    sidebarMenuHeight: clampSetting(
      'sidebarMenuHeight',
      Number(source.sidebarMenuHeight ?? DEFAULT_UI_SCALE_SETTINGS.sidebarMenuHeight)
    ),
    mainPadding: clampSetting('mainPadding', Number(source.mainPadding ?? DEFAULT_UI_SCALE_SETTINGS.mainPadding)),
    panelScale: clampSetting('panelScale', Number(source.panelScale ?? DEFAULT_UI_SCALE_SETTINGS.panelScale)),
  }
}

function settingsMatch(a: UiScaleSettings, b: UiScaleSettings) {
  return (Object.keys(DEFAULT_UI_SCALE_SETTINGS) as Array<keyof UiScaleSettings>).every((key) => a[key] === b[key])
}

function usesAutoMode(settings: UiScaleSettings) {
  return settings.mode === 'auto'
}

function getAdaptiveDefaultSettings(): UiScaleSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_UI_SCALE_SETTINGS
  }

  const screenWidth = window.innerWidth || window.screen?.width || 0
  const screenHeight = window.innerHeight || window.screen?.height || 0

  if (screenWidth < 1024) {
    return {
      mode: 'auto',
      overallScale: 0.92,
      sidebarWidth: 248,
      collapsedSidebarWidth: 66,
      sidebarMenuHeight: 34,
      mainPadding: 10,
      panelScale: 0.85,
    }
  }

  if (screenWidth <= 1280 || screenHeight <= 800) {
    return {
      mode: 'auto',
      overallScale: 0.84,
      sidebarWidth: 236,
      collapsedSidebarWidth: 62,
      sidebarMenuHeight: 34,
      mainPadding: 8,
      panelScale: 0.8,
    }
  }

  if (screenWidth < 1440 || screenHeight < 820) {
    return {
      mode: 'auto',
      overallScale: 0.9,
      sidebarWidth: 252,
      collapsedSidebarWidth: 68,
      sidebarMenuHeight: 34,
      mainPadding: 12,
      panelScale: 0.85,
    }
  }

  if (screenWidth < 2200 || screenHeight < 1100) {
    return {
      mode: 'auto',
      overallScale: 1,
      sidebarWidth: 264,
      collapsedSidebarWidth: 72,
      sidebarMenuHeight: 35,
      mainPadding: 14,
      panelScale: 0.88,
    }
  }

  if (screenWidth >= 2400) {
    const ultrawideScale = Math.min(1.5, Math.max(1.12, screenWidth / 2133))
    return {
      mode: 'auto',
      overallScale: ultrawideScale,
      sidebarWidth: Math.min(340, Math.round(276 * ultrawideScale)),
      collapsedSidebarWidth: Math.min(92, Math.round(76 * Math.min(1.18, ultrawideScale))),
      sidebarMenuHeight: Math.min(44, Math.round(36 * Math.min(1.15, ultrawideScale))),
      mainPadding: Math.min(28, Math.round(16 * Math.min(1.35, ultrawideScale))),
      panelScale: Math.min(1.35, Math.max(1, ultrawideScale)),
    }
  }

  return { ...DEFAULT_UI_SCALE_SETTINGS, mode: 'auto' }
}

function deriveLinkedScaleSettings(overallScale: number): Omit<UiScaleSettings, 'mode' | 'overallScale'> {
  const layoutScale = Math.min(1.3, Math.max(0.9, overallScale))
  const iconScale = Math.min(1.18, layoutScale)

  return {
    sidebarWidth: clampSetting('sidebarWidth', Math.round(DEFAULT_UI_SCALE_SETTINGS.sidebarWidth * layoutScale)),
    collapsedSidebarWidth: clampSetting(
      'collapsedSidebarWidth',
      Math.round(DEFAULT_UI_SCALE_SETTINGS.collapsedSidebarWidth * iconScale)
    ),
    sidebarMenuHeight: clampSetting('sidebarMenuHeight', Math.round(DEFAULT_UI_SCALE_SETTINGS.sidebarMenuHeight * layoutScale)),
    mainPadding: clampSetting('mainPadding', Math.round(DEFAULT_UI_SCALE_SETTINGS.mainPadding * layoutScale)),
    panelScale: clampSetting('panelScale', overallScale),
  }
}

function applyUiScaleSettings(settings: UiScaleSettings) {
  if (typeof document === 'undefined') {
    return
  }

  const root = document.documentElement
  root.style.fontSize = `${16 * settings.overallScale}px`
  root.style.setProperty('--ui-overall-scale', String(settings.overallScale))
  root.style.setProperty('--ui-inverse-scale', String(1 / settings.overallScale))
  root.style.setProperty('--ui-sidebar-expanded-width', `${settings.sidebarWidth}px`)
  root.style.setProperty('--ui-sidebar-collapsed-width', `${settings.collapsedSidebarWidth}px`)
  root.style.setProperty('--ui-sidebar-menu-height', `${settings.sidebarMenuHeight}px`)
  root.style.setProperty('--ui-main-padding', `${settings.mainPadding}px`)
  root.style.setProperty('--ui-panel-scale', String(settings.panelScale))
}

function readStoredSettings() {
  if (typeof window === 'undefined') {
    return DEFAULT_UI_SCALE_SETTINGS
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return getAdaptiveDefaultSettings()
    }

    const normalized = normalizeSettings(JSON.parse(raw), 'manual')
    if (settingsMatch(normalized, LEGACY_DEFAULT_UI_SCALE_SETTINGS)) {
      return getAdaptiveDefaultSettings()
    }

    return normalized
  } catch {
    return getAdaptiveDefaultSettings()
  }
}

function usesAdaptiveDefaults() {
  if (typeof window === 'undefined') {
    return false
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return true
    }

    const settings = normalizeSettings(JSON.parse(raw), 'manual')
    return usesAutoMode(settings) || settingsMatch(settings, LEGACY_DEFAULT_UI_SCALE_SETTINGS)
  } catch {
    return true
  }
}

export function UiScaleProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<UiScaleSettings>(DEFAULT_UI_SCALE_SETTINGS)

  useLayoutEffect(() => {
    const initialSettings = readStoredSettings()
    setSettings(initialSettings)
    applyUiScaleSettings(initialSettings)
  }, [])

  useLayoutEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        const nextSettings = readStoredSettings()
        setSettings(nextSettings)
        applyUiScaleSettings(nextSettings)
      }
    }

    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [])

  useLayoutEffect(() => {
    const handleViewportChange = () => {
      if (!usesAdaptiveDefaults()) {
        return
      }

      const nextSettings = getAdaptiveDefaultSettings()
      setSettings(nextSettings)
      applyUiScaleSettings(nextSettings)
    }

    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('orientationchange', handleViewportChange)
    return () => {
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('orientationchange', handleViewportChange)
    }
  }, [])

  const updateSettings = useCallback((nextSettings: Partial<UiScaleSettings>) => {
    const linkedSettings =
      nextSettings.overallScale !== undefined
        ? deriveLinkedScaleSettings(nextSettings.overallScale)
        : {}
    const normalized = normalizeSettings({ ...settings, mode: 'manual', ...linkedSettings, ...nextSettings }, 'manual')
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    applyUiScaleSettings(normalized)
    setSettings(normalized)
  }, [settings])

  const resetSettings = useCallback(() => {
    const defaults = getAdaptiveDefaultSettings()
    window.localStorage.removeItem(STORAGE_KEY)
    setSettings(defaults)
    applyUiScaleSettings(defaults)
  }, [])

  const value = useMemo(
    () => ({
      settings,
      updateSettings,
      resetSettings,
    }),
    [settings, updateSettings, resetSettings]
  )

  return <UiScaleContext.Provider value={value}>{children}</UiScaleContext.Provider>
}
