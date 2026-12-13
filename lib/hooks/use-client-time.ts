'use client'

import { useSyncExternalStore } from 'react'

let clientTimeSnapshot: number | null = null

const subscribe = () => {
  return () => {}
}

const getClientTimeSnapshot = () => {
  if (clientTimeSnapshot === null) {
    clientTimeSnapshot = Date.now()
  }
  return clientTimeSnapshot
}

const getServerTimeSnapshot = () => null

export function useClientTime() {
  return useSyncExternalStore(subscribe, getClientTimeSnapshot, getServerTimeSnapshot)
}
