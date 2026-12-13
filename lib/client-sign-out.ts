'use client'

import { signOut } from 'next-auth/react'

/**
 * Clears the NextAuth session, then returns to login on the browser's current
 * origin. Passing a relative callback directly to NextAuth can be expanded
 * against NEXTAUTH_URL, which changes localhost to 127.0.0.1 in local setups.
 */
export async function signOutToLogin(path = '/login'): Promise<void> {
  await signOut({ redirect: false })
  window.location.replace(path)
}
