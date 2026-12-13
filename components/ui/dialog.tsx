import * as React from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/utils"
import { X } from "@phosphor-icons/react"
import { Button } from "./button"

interface DialogProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  closeOnOutsideClick?: boolean
  children: React.ReactNode
}

// Context to pass onOpenChange to DialogContent
const DialogContext = React.createContext<{
  onOpenChange?: (open: boolean) => void
  titleId?: string
}>({})

const DialogCloseContext = React.createContext<{
  onClose?: () => void
  showCloseButton: boolean
}>({ showCloseButton: true })

const subscribeToDocument = () => () => {}
const getDocumentBody = () => document.body
const getServerDocumentBody = () => null

const Dialog = ({ open, onOpenChange, closeOnOutsideClick = false, children }: DialogProps) => {
  const layerRef = React.useRef<HTMLDialogElement>(null)
  const titleId = React.useId()
  const portalTarget = React.useSyncExternalStore(
    subscribeToDocument,
    getDocumentBody,
    getServerDocumentBody,
  )

  // Native modal dialogs enter the browser's top layer, so a dialog opened from
  // a side panel cannot fall behind it or send clicks to the panel underneath.
  React.useEffect(() => {
    if (!open) return

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const dialog = layerRef.current
    if (dialog && !dialog.open) dialog.showModal()

    return () => {
      if (dialog?.open) dialog.close()
      previouslyFocused?.focus()
    }
  }, [open])

  React.useEffect(() => {
    const dialog = layerRef.current
    if (!open || !closeOnOutsideClick || !dialog) return

    const handleOutsideMouseDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-stockims-dialog-content], [data-stockims-combobox-popup]')) return
      onOpenChange?.(false)
    }

    dialog.addEventListener('mousedown', handleOutsideMouseDown)
    return () => dialog.removeEventListener('mousedown', handleOutsideMouseDown)
  }, [closeOnOutsideClick, onOpenChange, open])

  const contextValue = React.useMemo(() => ({ onOpenChange, titleId }), [onOpenChange, titleId])

  if (!open || !portalTarget) return null

  const dialogContent = (
    <DialogContext.Provider value={contextValue}>
      <dialog
        ref={layerRef}
        data-stockims-modal-layer="true"
        aria-labelledby={titleId}
        className="pointer-events-auto fixed inset-0 z-[11000] m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent p-4 text-inherit backdrop:bg-black/60 backdrop:backdrop-blur-sm"
        onCancel={(event) => {
          event.preventDefault()
          event.stopPropagation()
          onOpenChange?.(false)
        }}
      >
        <div className="relative flex h-full w-full max-w-full items-center justify-center">
          {children}
        </div>
      </dialog>
    </DialogContext.Provider>
  )

  return createPortal(dialogContent, portalTarget)
}

interface DialogContentProps extends React.HTMLAttributes<HTMLDivElement> {
  onClose?: () => void
  showCloseButton?: boolean
}

const splitDialogChildren = (children: React.ReactNode) => {
  const headerElements: React.ReactNode[] = []
  const bodyElements: React.ReactNode[] = []

  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) {
      bodyElements.push(child)
      return
    }
    const type: any = child.type
    if (type?.displayName === "DialogHeader") {
      headerElements.push(child)
    } else {
      bodyElements.push(child)
    }
  })

  return { headerElements, bodyElements }
}

const DialogContent = React.forwardRef<
  HTMLDivElement,
  DialogContentProps
>(({ className, children, onClose, showCloseButton = true, ...props }, ref) => {
  const context = React.useContext(DialogContext)
  
  // Use onClose prop if provided, otherwise use context's onOpenChange
  const fallbackClose = React.useCallback(() => context.onOpenChange?.(false), [context])
  const handleClose = React.useMemo(() => onClose || fallbackClose, [onClose, fallbackClose])
  const { headerElements, bodyElements } = splitDialogChildren(children)
  const headerPresent = headerElements.length > 0
  const closeContextValue = React.useMemo(
    () => ({ onClose: handleClose, showCloseButton }),
    [handleClose, showCloseButton]
  )
  
  return (
    <DialogCloseContext.Provider value={closeContextValue}>
    <div
      ref={ref}
      data-stockims-dialog-content="true"
      className={cn(
          "relative mx-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[10px] border border-border/80 bg-popover text-popover-foreground shadow-[var(--shadow-lg)]",
          headerPresent ? "p-0" : "p-6",
        className
      )}
      {...props}
    >
        {headerPresent ? (
          <>
            <div className="sticky top-0 z-20 border-b border-border/80 bg-popover/95 px-5 pb-3 pt-5 backdrop-blur">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  {headerElements}
                </div>
      {showCloseButton && handleClose && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Close dialog"
                    className="mt-1 h-8 w-8"
                    onClick={handleClose}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
            <div className="px-5 pb-5 pt-4">
              {bodyElements}
            </div>
          </>
        ) : (
          children
        )}
        {!headerPresent && showCloseButton && handleClose && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close dialog"
          className="absolute right-4 top-4 z-20 h-8 w-8"
          onClick={handleClose}
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
    </DialogCloseContext.Provider>
  )
})
DialogContent.displayName = "DialogContent"

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => {
  return (
  <div
    className={cn(
        "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
    >
      {props.children}
    </div>
)
}
DialogHeader.displayName = "DialogHeader"

const DialogTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, children, id, ...props }, ref) => {
  const context = React.useContext(DialogContext)
  return (
  <h2
    ref={ref}
    id={id || context.titleId}
    className={cn(
      "text-base font-semibold leading-tight tracking-tight",
      className
    )}
    {...props}
  >
    {children}
  </h2>
  )
})
DialogTitle.displayName = "DialogTitle"

const DialogDescription = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("text-sm leading-5 text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = "DialogDescription"

export { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription }
