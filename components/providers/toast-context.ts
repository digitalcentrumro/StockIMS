'use client'

import { createContext, useContext } from 'react'
import type { Toast } from '@/components/ui/toast'

export interface ToastContextType {
  showToast: (message: string, type?: Toast['type'], duration?: number, action?: Toast['action']) => void
  showSuccess: (message: string, action?: Toast['action']) => void
  showError: (message: string, action?: Toast['action']) => void
  showInfo: (message: string, action?: Toast['action']) => void
  showWarning: (message: string, action?: Toast['action']) => void
  showConfirm: (message: string, onConfirm: () => void, onCancel?: () => void) => void
}

export const ToastContext = createContext<ToastContextType | undefined>(undefined)

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used within ToastProvider')
  }
  return context
}
