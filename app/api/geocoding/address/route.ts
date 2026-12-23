import { NextRequest, NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const addressSearchSchema = z.object({
  q: z.string().trim().min(3).max(200),
  country: z.string().trim().max(120).optional().nullable(),
})

interface NominatimResult {
  place_id?: number | string
  osm_id?: number | string
  display_name?: string
  lat?: string
  lon?: string
  category?: string
  type?: string
  address?: {
    city?: string
    town?: string
    village?: string
    municipality?: string
    country?: string
    postcode?: string
  }
}

export async function GET(req: NextRequest) {
  try {
    await requirePermissionKey('manage.offices')

    const parsed = addressSearchSchema.safeParse({
      q: req.nextUrl.searchParams.get('q') || '',
      country: req.nextUrl.searchParams.get('country') || null,
    })

    if (!parsed.success) {
      return NextResponse.json({ results: [] })
    }

    const { q, country } = parsed.data
    const normalizedQuery = country && !q.toLowerCase().includes(country.toLowerCase())
      ? `${q}, ${country}`
      : q

    const searchUrl = new URL('https://nominatim.openstreetmap.org/search')
    searchUrl.searchParams.set('format', 'jsonv2')
    searchUrl.searchParams.set('addressdetails', '1')
    searchUrl.searchParams.set('dedupe', '1')
    searchUrl.searchParams.set('limit', '6')
    searchUrl.searchParams.set('q', normalizedQuery)

    const response = await fetch(searchUrl, {
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'en',
        'User-Agent': 'StockIMS/1.0 (+https://github.com/digitalcentrumro/StockIMS)',
      },
      next: { revalidate: 24 * 60 * 60 },
    })

    if (!response.ok) {
      return NextResponse.json({ results: [] }, { status: response.status })
    }

    const data = await response.json() as NominatimResult[]
    const results = data
      .flatMap((item) => {
        const latitude = Number(item.lat)
        const longitude = Number(item.lon)

        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !item.display_name) {
          return []
        }

        return [{
          id: String(item.place_id ?? item.osm_id ?? item.display_name),
          displayName: item.display_name,
          latitude,
          longitude,
          category: item.category || null,
          type: item.type || null,
          city: item.address?.city || item.address?.town || item.address?.village || item.address?.municipality || null,
          country: item.address?.country || null,
          postcode: item.address?.postcode || null,
        }]
      })

    return NextResponse.json({ results })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to search addresses', results: [] },
      { status: 400 }
    )
  }
}
