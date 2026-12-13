'use client'

import { useEffect, useState } from 'react'

interface DynamicGreetingProps {
  userName: string
}

function getGreeting() {
  try {
    // Get user's local timezone
    const now = new Date()
    const hours = now.getHours()

    if (hours >= 5 && hours < 12) {
      return 'Good morning'
    }
    if (hours >= 12 && hours < 17) {
      return 'Good afternoon'
    }
    if (hours >= 17 || hours < 5) {
      return 'Good evening'
    }
    return 'Good morning'
  } catch {
    return 'Welcome back'
  }
}

export function DynamicGreeting({ userName }: DynamicGreetingProps) {
  // Keep the server and first browser render identical. The local-time greeting
  // is applied only after hydration, avoiding a text mismatch across time zones.
  const [greeting, setGreeting] = useState('Welcome back')

  useEffect(() => {
    setGreeting(getGreeting())
    const interval = window.setInterval(() => {
      setGreeting(getGreeting())
    }, 60 * 60 * 1000)

    return () => window.clearInterval(interval)
  }, [])

  return (
    <>
      <span className="font-semibold text-foreground">{greeting}</span>, {userName}
    </>
  )
}
