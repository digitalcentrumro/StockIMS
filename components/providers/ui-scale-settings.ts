export interface UiScaleSettings {
  mode: 'auto' | 'manual'
  overallScale: number
  sidebarWidth: number
  collapsedSidebarWidth: number
  sidebarMenuHeight: number
  mainPadding: number
  panelScale: number
}

export const DEFAULT_UI_SCALE_SETTINGS: UiScaleSettings = {
  mode: 'auto',
  overallScale: 1.04,
  sidebarWidth: 276,
  collapsedSidebarWidth: 76,
  sidebarMenuHeight: 36,
  mainPadding: 16,
  panelScale: 0.92,
}

export const UI_SCALE_LIMITS = {
  overallScale: { min: 0.82, max: 1.5, step: 0.01, unit: 'x' },
  sidebarWidth: { min: 220, max: 360, step: 4, unit: 'px' },
  collapsedSidebarWidth: { min: 60, max: 96, step: 2, unit: 'px' },
  sidebarMenuHeight: { min: 34, max: 48, step: 1, unit: 'px' },
  mainPadding: { min: 8, max: 36, step: 2, unit: 'px' },
  panelScale: { min: 0.8, max: 1.35, step: 0.01, unit: 'x' },
} satisfies Record<Exclude<keyof UiScaleSettings, 'mode'>, { min: number; max: number; step: number; unit: string }>
