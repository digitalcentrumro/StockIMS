'use client'

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  StockyAssistantView,
  type ChatMessage,
  type StockyStatus,
} from '@/components/stocky/stocky-assistant-view'

type StockyConversationState = Record<string, unknown>

function createChatMessage(message: Omit<ChatMessage, 'id'>): ChatMessage {
  return {
    ...message,
    id: typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  }
}

interface StockyConversationResponse {
  messages: ChatMessage[]
  conversationState: StockyConversationState | null
}

const STOCKY_GREETING = "Hi, I'm Stocky! Ready to help, what are you looking for?"

const STOCKY_HEADER_MESSAGES = [
  STOCKY_GREETING,
  'Need a quick inventory answer? Ask me.',
  'I can trace equipment, people, licenses, and history.',
  'Looking for an asset? I can help find it.',
  'Ask me what is assigned, available, or overdue.',
  'I can turn inventory data into a clear answer.',
  'Need an office, employee, or asset breakdown?',
  'Ask me about stock, assignments, or lifecycle status.',
  'I can help investigate changes across StockIMS.',
  'Need a fast operational summary? Ask away.',
  'I can compare equipment across offices and teams.',
  'Ask me which assets need attention.',
] as const

const STOCKY_WORKING_MESSAGES = [
  'Checking the relevant records…',
  'Looking through your inventory…',
  'Connecting the details…',
  'Reviewing the latest data…',
  'Tracing the matching records…',
  'Building a clear answer…',
  'Checking assignments and locations…',
  'Searching across StockIMS…',
  'Reviewing the operational history…',
  'Comparing the available records…',
  'Following the asset trail…',
  'Checking people, offices, and equipment…',
  'Gathering the relevant details…',
  'Validating the matching results…',
  'Organizing the findings…',
  'Looking for the exact match…',
  'Reviewing status and ownership…',
  'Cross-checking the inventory data…',
  'Working through the request…',
  'Preparing the answer…',
] as const

function nextPoolMessage<T extends readonly string[]>(messages: T, current: string): T[number] {
  if (messages.length === 1) return messages[0]
  let next = messages[Math.floor(Math.random() * messages.length)]
  while (next === current) next = messages[Math.floor(Math.random() * messages.length)]
  return next
}

export function StockyAssistant() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [mobilePromptOpen, setMobilePromptOpen] = useState(false)
  const [input, setInput] = useState('')
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([
    createChatMessage({ role: 'assistant', content: STOCKY_GREETING }),
  ])
  const [hasLocalMessages, setHasLocalMessages] = useState(false)
  const [sending, setSending] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [headerMessage, setHeaderMessage] = useState<string>(STOCKY_HEADER_MESSAGES[0])
  const [typedHeaderMessage, setTypedHeaderMessage] = useState('')
  const [workingMessage, setWorkingMessage] = useState<string>(STOCKY_WORKING_MESSAGES[0])
  const inputRef = useRef<HTMLInputElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const conversationStateRef = useRef<StockyConversationState | null>(null)

  useEffect(() => {
    const openFromNavigation = () => setOpen(true)
    window.addEventListener('stocky-open-request', openFromNavigation)
    return () => window.removeEventListener('stocky-open-request', openFromNavigation)
  }, [])

  const { data: status } = useQuery<StockyStatus>({
    queryKey: ['stocky-status'],
    queryFn: async () => {
      const response = await fetch('/api/stocky/status', { cache: 'no-store' })
      if (!response.ok) return { enabled: false, configured: false, allowed: false }
      return response.json()
    },
    staleTime: 0,
    refetchOnMount: 'always',
  })

  const visible = status?.allowed === true
  const conversationScopeKey = status?.scopeKey || status?.userId
  const conversationQueryKey = ['stocky-conversation', conversationScopeKey] as const
  const { data: storedConversation } = useQuery<StockyConversationResponse>({
    queryKey: conversationQueryKey,
    queryFn: async () => {
      const response = await fetch('/api/stocky/conversation', { cache: 'no-store' })
      if (!response.ok) throw new Error('Stocky conversation could not be loaded.')
      return response.json()
    },
    enabled: visible && Boolean(conversationScopeKey),
    staleTime: 15_000,
  })
  const messages = hasLocalMessages || !storedConversation?.messages.length
    ? localMessages
    : storedConversation.messages
  const headerMessages = useMemo(
    () => status?.headerMessages?.length ? status.headerMessages : [...STOCKY_HEADER_MESSAGES],
    [status?.headerMessages],
  )
  const workingMessages = useMemo(
    () => status?.workingMessages?.length ? status.workingMessages : [...STOCKY_WORKING_MESSAGES],
    [status?.workingMessages],
  )
  const disabledReason = useMemo(() => {
    if (!status?.enabled) return 'Stocky is disabled.'
    if (!status?.configured) return 'Stocky is not configured.'
    if (!status?.allowed) return 'Your user does not have Stocky access.'
    return null
  }, [status])

  useEffect(() => {
    const interval = window.setInterval(() => {
      setHeaderMessage((current) => nextPoolMessage(headerMessages, current))
    }, 6_000)
    return () => window.clearInterval(interval)
  }, [headerMessages])

  useEffect(() => {
    setTypedHeaderMessage('')
    let index = 0
    const interval = window.setInterval(() => {
      index += 1
      setTypedHeaderMessage(headerMessage.slice(0, index))
      if (index >= headerMessage.length) window.clearInterval(interval)
    }, 28)
    return () => window.clearInterval(interval)
  }, [headerMessage])

  useEffect(() => {
    if (!sending) return
    setWorkingMessage((current) => nextPoolMessage(workingMessages, current))
    const interval = window.setInterval(() => {
      setWorkingMessage((current) => nextPoolMessage(workingMessages, current))
    }, 2_400)
    return () => window.clearInterval(interval)
  }, [sending, workingMessages])

  useEffect(() => {
    if (!open || sending) return
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [open, sending])

  useEffect(() => {
    if (!open) return
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, open, sending, workingMessage])

  useEffect(() => {
    if (!visible || !conversationScopeKey) return

    const mobileViewport = window.matchMedia('(max-width: 767px)')
    const storageKey = `stockims-mobile-entry-choice:${conversationScopeKey}`
    const syncPrompt = () => {
      if (!mobileViewport.matches) {
        setMobilePromptOpen(false)
        return
      }

      setMobilePromptOpen(window.sessionStorage.getItem(storageKey) !== 'dismissed')
    }

    syncPrompt()
    mobileViewport.addEventListener('change', syncPrompt)
    return () => mobileViewport.removeEventListener('change', syncPrompt)
  }, [conversationScopeKey, visible])

  if (!visible) return null

  const dismissMobilePrompt = () => {
    if (conversationScopeKey) {
      window.sessionStorage.setItem(`stockims-mobile-entry-choice:${conversationScopeKey}`, 'dismissed')
    }
    setMobilePromptOpen(false)
  }

  const openStockyFromMobilePrompt = () => {
    dismissMobilePrompt()
    setOpen(true)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const message = input.trim()
    if (!message || sending) return

    const nextMessages: ChatMessage[] = [...messages, createChatMessage({ role: 'user', content: message })]
    setLocalMessages(nextMessages)
    setHasLocalMessages(true)
    setInput('')
    setSending(true)

    try {
      const response = await fetch('/api/stocky/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          history: messages.slice(-6),
          ...((conversationStateRef.current || storedConversation?.conversationState)
            ? { conversationState: conversationStateRef.current || storedConversation?.conversationState }
            : {}),
        }),
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Stocky could not answer right now.')
      }

      const data = await response.json()
      conversationStateRef.current = data.conversationState || null
      setLocalMessages([...nextMessages, createChatMessage({ role: 'assistant', content: data.answer, references: data.references || [] })])
    } catch (error: unknown) {
      const messageText = error instanceof Error ? error.message : disabledReason
      setLocalMessages([
        ...nextMessages,
        createChatMessage({ role: 'assistant', content: messageText || 'Stocky could not answer right now.' }),
      ])
    } finally {
      setSending(false)
    }
  }

  const handleClearChat = async () => {
    if (clearing || sending) return
    setClearing(true)
    try {
      const response = await fetch('/api/stocky/conversation', { method: 'DELETE' })
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        throw new Error(error.error || 'Stocky chat could not be cleared.')
      }
      conversationStateRef.current = null
      const emptyConversation: StockyConversationResponse = { messages: [], conversationState: null }
      queryClient.setQueryData(conversationQueryKey, emptyConversation)
      setLocalMessages([createChatMessage({ role: 'assistant', content: STOCKY_GREETING })])
      setHasLocalMessages(false)
    } catch (error) {
      const messageText = error instanceof Error ? error.message : 'Stocky chat could not be cleared.'
      setLocalMessages([
        ...messages,
        createChatMessage({ role: 'assistant', content: messageText }),
      ])
      setHasLocalMessages(true)
    } finally {
      setClearing(false)
    }
  }

  return (
    <StockyAssistantView
      open={open}
      setOpen={setOpen}
      mobilePromptOpen={mobilePromptOpen}
      dismissMobilePrompt={dismissMobilePrompt}
      openStockyFromMobilePrompt={openStockyFromMobilePrompt}
      typedHeaderMessage={typedHeaderMessage}
      status={status}
      handleClearChat={handleClearChat}
      clearing={clearing}
      sending={sending}
      messages={messages}
      workingMessage={workingMessage}
      messagesEndRef={messagesEndRef}
      handleSubmit={handleSubmit}
      inputRef={inputRef}
      input={input}
      setInput={setInput}
      greeting={STOCKY_GREETING}
    />
  )
}
