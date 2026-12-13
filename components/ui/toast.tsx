'use client'

import { useEffect } from 'react'
import { CheckCircle, Info, WarningCircle, X } from '@phosphor-icons/react'
import { Button } from './button'
import { Alert, AlertDescription, AlertTitle } from './alert'

const AlertCircle = WarningCircle
const AlertTriangle = WarningCircle
const CheckCircle2 = CheckCircle

export type ToastType = 'success' | 'error' | 'info' | 'warning'

export interface Toast {
  id: string
  message: string
  type: ToastType
  duration?: number
  action?: {
    label: string
    onClick: () => void
  }
}

interface ToastProps {
  toast: Toast
  onRemove: (id: string) => void
}

const icons = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
  warning: AlertTriangle,
}

const titles = {
  success: 'Success',
  error: 'Error',
  info: 'Info',
  warning: 'Warning',
}

export function ToastComponent({ toast, onRemove }: ToastProps) {
  const Icon = icons[toast.type]

  useEffect(() => {
    const timer = setTimeout(() => {
      onRemove(toast.id)
    }, toast.duration || 5000)

    return () => clearTimeout(timer)
  }, [toast.id, toast.duration, onRemove])

  return (
    <Alert
      className="pointer-events-auto w-fit max-w-[calc(100vw-2rem)] min-w-0 border-black/10 bg-[#eef0f2] pr-10 text-black shadow-[var(--shadow-lg)] backdrop-blur animate-slide-up dark:border-white/80 dark:bg-white dark:text-black dark:[&>svg]:text-black sm:max-w-lg [&>svg]:text-black"
    >
      <Icon className="absolute left-4 top-4 h-4 w-4" />
      <div className="pl-7">
        <AlertTitle className="text-sm font-semibold text-black">{titles[toast.type]}</AlertTitle>
        <AlertDescription className="max-w-[28rem] whitespace-pre-line break-words text-sm text-black/85">
          {toast.message}
        </AlertDescription>
        <Button
          variant="ghost"
          size="sm"
          className="absolute right-2 top-2 h-6 w-6 border-0 p-0 text-black hover:bg-black/5 hover:text-black"
          onClick={() => onRemove(toast.id)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      {toast.action && (
        <div className="ml-7 mt-3 flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-7 border-black/15 bg-white/60 px-3 text-xs text-black hover:bg-white hover:text-black"
            onClick={() => {
              toast.action?.onClick()
              onRemove(toast.id)
            }}
          >
            {toast.action.label}
          </Button>
        </div>
      )}
    </Alert>
  )
}
