'use client'

import { useId } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { DownloadSimple, Printer } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface EquipmentQrViewerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: string
  filename: string
}

export function EquipmentQrViewer({ open, onOpenChange, value, filename }: EquipmentQrViewerProps) {
  const svgId = `equipment-qr-${useId().replace(/:/g, '')}`

  const download = () => {
    const svg = document.getElementById(svgId)
    if (!svg) return
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${filename}.svg`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const print = () => {
    const svg = document.getElementById(svgId)
    const popup = window.open('', '_blank', 'noopener,noreferrer')
    if (!svg || !popup) return
    const style = popup.document.createElement('style')
    style.textContent = 'html,body{margin:0;width:100%;height:100%;display:grid;place-items:center}svg{width:min(90vw,90vh);height:min(90vw,90vh)}'
    popup.document.head.replaceChildren(style)
    popup.document.body.replaceChildren(popup.document.importNode(svg, true))
    popup.focus()
    setTimeout(() => { popup.print(); popup.close() }, 200)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Asset QR</DialogTitle></DialogHeader>
        <div className="flex flex-col items-center gap-4">
          <div className="bg-white p-3"><QRCodeSVG id={svgId} value={value} size={280} level="M" includeMargin /></div>
          <div className="flex w-full gap-2">
            <Button variant="outline" className="flex-1" onClick={download}><DownloadSimple className="mr-2 h-4 w-4" />Download</Button>
            <Button variant="outline" className="flex-1" onClick={print}><Printer className="mr-2 h-4 w-4" />Print</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
