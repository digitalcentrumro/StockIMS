'use client'

import { useState } from 'react'
import { Check, Copy } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { copyToClipboard } from '@/lib/utils/clipboard'
import { useToast } from '@/components/providers/toast-context'
import { cn } from '@/lib/utils'

interface CopyButtonProps {
  text: string
  label?: string
  ariaLabel?: string
  variant?: 'default' | 'outline' | 'ghost'
  size?: 'sm' | 'lg' | 'default' | 'icon'
  className?: string
}

export function CopyButton({
  text,
  label,
  ariaLabel,
  variant = 'ghost',
  size = 'sm',
  className,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const toast = useToast()

  const handleCopy = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const success = await copyToClipboard(text)
    if (success) {
      setCopied(true)
      toast.showSuccess('Copied!')
      setTimeout(() => setCopied(false), 2000)
    } else {
      toast.showError('Failed to copy to clipboard')
    }
  }

  return (
    <Button
      variant={variant}
      size={size}
      onClick={handleCopy}
      className={cn('gap-1.5', className)}
      aria-label={copied ? 'Copied to clipboard' : ariaLabel || label || 'Copy to clipboard'}
      title={label ? undefined : copied ? 'Copied to clipboard' : 'Copy to clipboard'}
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5" />
          {label ? 'Copied' : ''}
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />
          {label}
        </>
      )}
    </Button>
  )
}
