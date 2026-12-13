'use client'

import type { Dispatch, FormEvent, RefObject, SetStateAction } from 'react'
import Link from 'next/link'
import { PaperPlaneTilt, Trash } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { cn } from '@/lib/utils'

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  references?: Array<{ label: string; href: string }>
}

export interface StockyStatus {
  enabled: boolean
  configured: boolean
  allowed: boolean
  userId?: string
  scopeKey?: string
  assistantSubtitle?: string
  headerMessages?: string[]
  workingMessages?: string[]
  showRelatedLinks?: boolean
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function StockyAnswerText({ content, references = [] }: Pick<ChatMessage, 'content' | 'references'>) {
  const links = new Map<string, { label: string; href: string }>()
  for (const reference of references) {
    if (!reference.href.startsWith('/')) continue
    const aliases = [reference.label, reference.label.includes(':') ? reference.label.split(':').slice(1).join(':').trim() : '']
    for (const alias of aliases) {
      if (alias.length < 2) continue
      const key = alias.toLocaleLowerCase()
      if (!links.has(key)) links.set(key, { label: alias, href: reference.href })
    }
  }

  const aliases = Array.from(links.values()).sort((left, right) => right.label.length - left.label.length)
  if (aliases.length === 0) return <>{content}</>

  const expression = new RegExp(`(${aliases.map((item) => escapeRegExp(item.label)).join('|')})`, 'gi')
  let contentOffset = 0
  return content.split(expression).map((part) => {
    const partOffset = contentOffset
    contentOffset += part.length
    const match = links.get(part.toLocaleLowerCase())
    return match ? (
      <Link key={`${match.href}-${partOffset}`} href={match.href} className="font-medium text-primary underline decoration-primary/35 underline-offset-2 hover:decoration-primary">
        {part}
      </Link>
    ) : <span key={`text-${partOffset}`}>{part}</span>
  })
}

function StockyAvatar({ compact = false }: { compact?: boolean }) {
  return (
    <span className={cn('stocky-avatar-frame relative grid shrink-0 place-items-center overflow-hidden bg-transparent', compact ? 'h-8 w-8' : 'h-9 w-9')} aria-hidden="true">
      <span className={cn('stocky-avatar-surface block bg-center bg-no-repeat [background-size:contain]', compact ? 'h-[30px] w-[30px]' : 'h-[34px] w-[34px]')} />
    </span>
  )
}

export function StockyAssistantView({
  open,
  setOpen,
  mobilePromptOpen,
  dismissMobilePrompt,
  openStockyFromMobilePrompt,
  typedHeaderMessage,
  status,
  handleClearChat,
  clearing,
  sending,
  messages,
  workingMessage,
  messagesEndRef,
  handleSubmit,
  inputRef,
  input,
  setInput,
  greeting,
}: {
  open: boolean
  setOpen: Dispatch<SetStateAction<boolean>>
  mobilePromptOpen: boolean
  dismissMobilePrompt: () => void
  openStockyFromMobilePrompt: () => void
  typedHeaderMessage: string
  status?: StockyStatus
  handleClearChat: () => void
  clearing: boolean
  sending: boolean
  messages: ChatMessage[]
  workingMessage: string
  messagesEndRef: RefObject<HTMLDivElement>
  handleSubmit: (event: FormEvent) => void
  inputRef: RefObject<HTMLInputElement>
  input: string
  setInput: Dispatch<SetStateAction<string>>
  greeting: string
}) {
  return (
    <div className="relative flex w-full justify-center">
      <Dialog open={mobilePromptOpen} onOpenChange={(nextOpen) => { if (!nextOpen) dismissMobilePrompt() }}>
        <DialogContent className="max-w-[calc(100vw-2rem)] overflow-hidden p-0 sm:hidden">
          <DialogHeader className="pr-1 text-left">
            <div className="mb-3 flex items-center gap-3">
              <StockyAvatar />
              <div><DialogTitle>Welcome to StockIMS</DialogTitle><DialogDescription className="mt-1">How would you like to continue?</DialogDescription></div>
            </div>
          </DialogHeader>
          <div className="grid gap-2.5">
            <Button type="button" className="h-11 justify-center" onClick={openStockyFromMobilePrompt}>Use Stocky</Button>
            <Button type="button" variant="outline" className="h-11 justify-center" onClick={dismissMobilePrompt}>Use App</Button>
          </div>
        </DialogContent>
      </Dialog>

      <button type="button" aria-label={open ? 'Close Stocky assistant' : 'Open Stocky assistant'} aria-expanded={open} aria-controls="stocky-chat-panel" aria-haspopup="dialog" className="group flex h-10 w-10 min-w-0 items-center gap-1.5 overflow-hidden rounded-[10px] border border-[hsl(var(--shell-border))] bg-[hsl(var(--shell-active))] p-0.5 text-left text-[hsl(var(--shell-foreground))] shadow-[0_1px_2px_hsl(var(--shell-foreground)/0.06)] transition-[transform,background-color,border-color,box-shadow] hover:-translate-y-px hover:border-[hsl(var(--shell-muted)/0.45)] hover:bg-[hsl(var(--shell-hover))] hover:shadow-[var(--shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transform-none lg:w-[min(390px,38vw)] lg:px-1 xl:w-[min(430px,38vw)]" onClick={() => setOpen((current) => !current)}>
        <StockyAvatar />
        <span className="hidden min-w-0 flex-1 items-baseline gap-2.5 lg:flex">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[0.8125rem] font-bold tracking-[-0.01em]">Stocky AI<span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_0_3px_hsl(160_84%_39%/0.12)]" /></span>
          <span className="truncate text-[0.6875rem] text-[hsl(var(--shell-muted))]">{typedHeaderMessage}<span className="ml-0.5 inline-block h-3 w-px animate-pulse bg-current align-middle" aria-hidden="true" /></span>
        </span>
      </button>

      <DetailSidePanel open={open} onOpenChange={setOpen} title="Stocky AI" description={status?.assistantSubtitle || 'IT Assistant'} size="compact" contentClassName="flex flex-col overflow-hidden p-0" actions={(
        <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground" onClick={handleClearChat} disabled={clearing || sending || (messages.length === 1 && messages[0]?.content === greeting)} aria-label="Clear Stocky chat">
          <Trash className="h-4 w-4" />{clearing ? 'Clearing...' : 'Clear chat'}
        </Button>
      )}>
        <div id="stocky-chat-panel" className="stocky-chat-panel flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-4" aria-live="polite">
            {messages.map((message) => (
              <div key={message.id} className={cn('w-fit max-w-[84%] rounded-xl px-3 py-2.5 text-[0.8125rem] leading-[1.5]', message.role === 'user' ? 'ml-auto rounded-br-[4px] bg-foreground text-background' : 'mr-auto rounded-bl-[4px] border border-border/60 bg-muted/55 text-foreground')}>
                <div className="whitespace-pre-wrap">{message.role === 'assistant' ? <StockyAnswerText content={message.content} references={status?.showRelatedLinks === false ? [] : message.references} /> : message.content}</div>
                {status?.showRelatedLinks !== false && message.role === 'assistant' && message.references && message.references.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 border-t border-border/70 pt-2">
                    {message.references.slice(0, 8).map((reference) => <Link key={`${reference.href}-${reference.label}`} href={reference.href} className="rounded-md border border-border/80 bg-background/80 px-2 py-1 text-[0.6875rem] font-medium text-foreground transition-colors hover:bg-accent">{reference.label}</Link>)}
                  </div>
                )}
              </div>
            ))}
            {sending && <div className="mr-auto max-w-[84%] rounded-xl rounded-bl-[4px] border border-border/60 bg-muted/55 px-3 py-2.5 text-[0.8125rem] text-muted-foreground">{workingMessage}</div>}
            <div ref={messagesEndRef} aria-hidden="true" />
          </div>
          <form onSubmit={handleSubmit} className="border-t border-border/80 p-2.5">
            <div className="flex items-center gap-2">
              <Input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ask Stocky about equipment, licenses..." aria-label="Message Stocky" autoComplete="off" disabled={sending} className="h-10 rounded-[9px] bg-muted/45 text-[16px] sm:text-xs" />
              <Button type="submit" size="icon" className="h-10 w-10 shrink-0 rounded-[9px]" disabled={sending || !input.trim()} aria-label="Send message"><PaperPlaneTilt className="h-[18px] w-[18px]" /></Button>
            </div>
          </form>
        </div>
      </DetailSidePanel>
    </div>
  )
}
