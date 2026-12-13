'use client'

import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { DownloadSimple, Printer, QrCode } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'

const Download = DownloadSimple

interface EmployeeQRCodeProps {
  employeeId: string
  employeeName: string
  size?: number // Small size for inline display
}

export function EmployeeQRCode({ employeeId, employeeName, size = 80 }: EmployeeQRCodeProps) {
  const [isOpen, setIsOpen] = useState(false)
  const { data: qrProtection } = useQuery<{ enabled: boolean }>({
    queryKey: ['qr-protection-status'],
    queryFn: async () => {
      const res = await fetch('/api/integrations/qr-protection')
      if (!res.ok) return { enabled: false }
      return res.json()
    },
  })
  const employeePath = `/employees?selected=${encodeURIComponent(employeeId)}`
  const qrUrl = typeof window === 'undefined' ? employeePath : `${window.location.origin}${employeePath}`

  if (!qrProtection?.enabled) {
    return null
  }

  const handleDownload = () => {
    // Create a canvas element to convert SVG to image
    const svg = document.getElementById('qr-code-svg')
    if (!svg) return

    const svgData = new XMLSerializer().serializeToString(svg)
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const img = new Image()
    
    // Set canvas size (QR code is 256px + margins)
    const canvasSize = 300
    canvas.width = canvasSize
    canvas.height = canvasSize
    
    img.onerror = () => {
      console.error('Failed to load SVG image')
    }
    
    // Use a data URL with proper encoding
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(svgBlob)
    
    img.onload = () => {
      URL.revokeObjectURL(url) // Clean up
      
      if (ctx) {
        // Clear canvas with white background
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvasSize, canvasSize)
        
        // Draw the QR code image
        ctx.drawImage(img, 0, 0, canvasSize, canvasSize)
        
        // Download as PNG
        canvas.toBlob((blob) => {
          if (blob) {
            const downloadUrl = URL.createObjectURL(blob)
            const downloadLink = document.createElement('a')
            downloadLink.download = `employee-qr-${employeeName.replace(/\s+/g, '-')}-${employeeId}.png`
            downloadLink.href = downloadUrl
            downloadLink.click()
            URL.revokeObjectURL(downloadUrl)
          }
        }, 'image/png')
      }
    }
    
    img.src = url
  }

  const handlePrint = () => {
    const printWindow = window.open('', '_blank')
    if (!printWindow) return

    const svg = document.getElementById('qr-code-svg')
    if (!svg) return

    const printDocument = printWindow.document
    printDocument.title = `Employee QR Code - ${employeeName}`

    const style = printDocument.createElement('style')
    style.textContent = `
      body {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        min-height: 100vh;
        margin: 0;
        font-family: Arial, sans-serif;
      }
      .qr-container {
        text-align: center;
      }
      .employee-name {
        margin-top: 20px;
        font-size: 18px;
        font-weight: bold;
      }
      @media print {
        body { margin: 0; }
      }
    `

    const container = printDocument.createElement('div')
    container.className = 'qr-container'
    container.appendChild(printDocument.importNode(svg, true))

    const name = printDocument.createElement('div')
    name.className = 'employee-name'
    name.textContent = employeeName
    container.appendChild(name)

    printDocument.head.replaceChildren(style)
    printDocument.body.replaceChildren(container)
    printWindow.focus()
    setTimeout(() => {
      printWindow.print()
      printWindow.close()
    }, 250)
  }

  return (
    <>
      {/* Small QR Code Display */}
      <button
        type="button"
        className="cursor-pointer hover:opacity-80 transition-opacity"
        onClick={() => setIsOpen(true)}
        title="Click to view QR code"
        aria-label="View QR code"
      >
        <div className="p-2 bg-white dark:bg-gray-800 rounded-lg border-2 border-dashed border-muted-foreground/30 hover:border-primary/50 transition-colors flex items-center justify-center">
          <QRCodeSVG
            value={qrUrl}
            size={size}
            level="M"
            includeMargin={true}
          />
        </div>
        <div className="text-xs text-center text-muted-foreground mt-1 flex items-center justify-center gap-1">
          <QrCode className="h-3 w-3" />
          <span>QR Code</span>
        </div>
      </button>

      {/* Enlarged QR Code Dialog */}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Employee QR Code</DialogTitle>
            <DialogDescription>
              Scan this QR code to open {employeeName}&apos;s authenticated StockIMS employee profile.
            </DialogDescription>
          </DialogHeader>
          
          <div className="flex flex-col items-center space-y-4 py-4">
            <div className="p-4 bg-white dark:bg-gray-800 rounded-lg border-2">
              <QRCodeSVG
                id="qr-code-svg"
                value={qrUrl}
                size={256}
                level="M"
                includeMargin={true}
              />
            </div>
            
            <div className="text-center">
              <p className="font-semibold">{employeeName}</p>
            </div>

            <div className="flex gap-2 w-full">
              <Button
                variant="outline"
                onClick={handleDownload}
                className="flex-1"
              >
                <Download className="h-4 w-4 mr-2" />
                Download
              </Button>
              <Button
                variant="outline"
                onClick={handlePrint}
                className="flex-1"
              >
                <Printer className="h-4 w-4 mr-2" />
                Print
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
