import { NextResponse } from 'next/server'

/**
 * API endpoint to check if Azure AD is configured
 * Used by frontend to determine if Microsoft login should be available
 * Uses the same startup environment configuration as NextAuth.
 */
export async function GET() {
  // Check environment variables first
  const envConfigured = !!(
    process.env.AZURE_AD_CLIENT_ID &&
    process.env.AZURE_AD_CLIENT_SECRET &&
    process.env.AZURE_AD_TENANT_ID
  )

  return NextResponse.json({ configured: envConfigured })
}
