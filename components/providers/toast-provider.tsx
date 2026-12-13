'use client'

import { useState, useCallback, useEffect, useMemo, useSyncExternalStore, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Toast, ToastComponent } from '@/components/ui/toast'
import { ToastContext } from './toast-context'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

interface ConfirmDialog {
  id: string
  message: string
  onConfirm: () => void
  onCancel?: () => void
}

let fallbackIdCounter = 0
const MAX_VISIBLE_TOASTS = 5
const subscribeToMount = () => () => undefined
const getMountedSnapshot = () => true
const getServerMountedSnapshot = () => false

// A native modal dialog lives in the browser top layer and outranks every
// document z-index. Track the active dialog so toast feedback shares that
// layer instead of rendering invisibly behind it.
const subscribeToToastPortalTarget = (callback: () => void) => {
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['open'],
    childList: true,
    subtree: true,
  })
  document.addEventListener('focusin', callback)

  return () => {
    observer.disconnect()
    document.removeEventListener('focusin', callback)
  }
}

const getToastPortalTarget = (): HTMLElement => {
  const focusedDialog = document.activeElement?.closest<HTMLDialogElement>('dialog[open]')
  if (focusedDialog?.isConnected) return focusedDialog

  const openDialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]')
  return openDialogs[openDialogs.length - 1] ?? document.body
}

const getServerToastPortalTarget = () => null

function createUiId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `ui-${Date.now()}-${fallbackIdCounter++}`
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [confirms, setConfirms] = useState<ConfirmDialog[]>([])
  const mounted = useSyncExternalStore(subscribeToMount, getMountedSnapshot, getServerMountedSnapshot)
  const toastPortalTarget = useSyncExternalStore(
    subscribeToToastPortalTarget,
    getToastPortalTarget,
    getServerToastPortalTarget,
  )

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id))
  }, [])

  const removeConfirm = useCallback((id: string) => {
    setConfirms((prev) => prev.filter((confirm) => confirm.id !== id))
  }, [])

  const showToast = useCallback(
    (message: string, type: Toast['type'] = 'info', duration = 5000, action?: Toast['action']) => {
      const id = createUiId()
      const nextToast = { id, message, type, duration, action }
      setToasts((prev) => {
        // Replace an identical toast and refresh its timer instead of allowing
        // repeated denied clicks or failing requests to build a large stack.
        const withoutDuplicate = prev.filter(
          (toast) => !(toast.type === type && toast.message.trim() === message.trim()),
        )
        return [...withoutDuplicate, nextToast].slice(-MAX_VISIBLE_TOASTS)
      })
    },
    []
  )

  const showSuccess = useCallback((message: string, action?: Toast['action']) => {
    showToast(message, 'success', 5000, action)
  }, [showToast])

  const showError = useCallback((message: string, action?: Toast['action']) => {
    showToast(message, 'error', 5000, action)
  }, [showToast])

  const showInfo = useCallback((message: string, action?: Toast['action']) => {
    showToast(message, 'info', 5000, action)
  }, [showToast])

  const showWarning = useCallback((message: string, action?: Toast['action']) => {
    showToast(message, 'warning', 5000, action)
  }, [showToast])

  const showConfirm = useCallback(
    (message: string, onConfirm: () => void, onCancel?: () => void) => {
      const id = createUiId()
      setConfirms((prev) => [...prev, { id, message, onConfirm, onCancel }])
    },
    []
  )

  const value = useMemo(() => ({
    showToast,
    showSuccess,
    showError,
    showInfo,
    showWarning,
    showConfirm,
  }), [showToast, showSuccess, showError, showInfo, showWarning, showConfirm])

  useEffect(() => {
    const handleAccessDenied = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail
      showWarning(
        detail?.message || 'This action is not available with your current role and access settings.',
      )
    }

    window.addEventListener('stockims:access-denied', handleAccessDenied)
    return () => window.removeEventListener('stockims:access-denied', handleAccessDenied)
  }, [showWarning])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {mounted && toastPortalTarget && createPortal(
        <div
          aria-live="polite"
          aria-atomic="false"
          className="pointer-events-none fixed inset-x-4 bottom-4 z-[2147483647] isolate flex flex-col items-end gap-2 sm:left-auto sm:right-4"
          data-stockims-toast-viewport
        >
          {toasts.map((toast) => (
            <div key={toast.id} className="pointer-events-auto">
              <ToastComponent toast={toast} onRemove={removeToast} />
            </div>
          ))}
        </div>,
        toastPortalTarget,
      )}
      {confirms.map((confirm) => (
        <AlertDialog
          key={confirm.id}
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              removeConfirm(confirm.id)
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you sure?</AlertDialogTitle>
              <AlertDialogDescription>{confirm.message}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel
                onClick={() => {
                  confirm.onCancel?.()
                  removeConfirm(confirm.id)
                }}
              >
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  confirm.onConfirm()
                  removeConfirm(confirm.id)
                }}
              >
                Continue
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ))}
    </ToastContext.Provider>
  )
}
