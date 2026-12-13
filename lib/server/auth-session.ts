import 'server-only'

import { cache } from 'react'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

/** Request-scoped session lookup shared by layouts and Server Components. */
export const getCurrentSession = cache(() => getServerSession(authOptions))
