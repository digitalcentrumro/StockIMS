'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Buildings } from '@phosphor-icons/react'

const Building2 = Buildings
import { Card, CardContent } from '@/components/ui/card'
import { useTheme } from 'next-themes'
import { useIsClient } from '@/lib/hooks/use-is-client'

const officeMarkerIcon = L.divIcon({
  className: 'stockims-office-marker',
  html: '<span aria-hidden="true">●</span>',
  iconSize: [28, 36],
  iconAnchor: [14, 34],
  popupAnchor: [0, -32],
})

const officePinIcon = L.divIcon({
  className: 'stockims-office-marker',
  html: '<svg aria-hidden="true" viewBox="0 0 24 32" width="24" height="32" fill="none"><path d="M12 31C9.8 27.7 2 19.2 2 12A10 10 0 1 1 22 12c0 7.2-7.8 15.7-10 19Z" fill="currentColor"/><circle cx="12" cy="12" r="4" fill="white"/></svg>',
  iconSize: [24, 32],
  iconAnchor: [12, 31],
  popupAnchor: [0, -29],
})
void officeMarkerIcon

interface Office {
  id: string
  name: string
  country?: string | null
  address?: string | null
  latitude?: number | null
  longitude?: number | null
}

interface MapViewProps {
  offices: Office[]
  officesByCountry: Record<string, Office[]>
  onCountryClick: (country: string) => void
}

// Normalize country names to match our coordinate map
const normalizeCountry = (name?: string | null) => {
  if (!name) return ''
  const cleaned = name.replace(/\s*\(.*?\)/g, '').trim()
  const map: Record<string, string> = {
    'United States of America': 'United States',
    'United Kingdom of Great Britain and Northern Ireland': 'United Kingdom',
    'Korea, Republic of': 'South Korea',
    'Korea (Republic of)': 'South Korea',
    'Taiwan, Province of China': 'Taiwan',
    'Taiwan Province of China': 'Taiwan',
    'Czechia': 'Czech Republic',
    'Viet Nam': 'Vietnam',
    'Philippines (the)': 'Philippines',
    'United Arab Emirates (the)': 'United Arab Emirates',
    'United States': 'United States',
    'United Kingdom': 'United Kingdom',
  }
  return map[cleaned] || cleaned
}

// Country coordinates (simplified - using approximate centers)
const countryCoordinates: Record<string, [number, number]> = {
  'Romania': [45.9432, 24.9668],
  'Malta': [35.9375, 14.3754],
  'Gibraltar': [36.1408, -5.3536],
  'Serbia': [44.0165, 21.0059],
  'Taiwan': [23.6978, 120.9605],
  'United States': [37.0902, -95.7129],
  'United Kingdom': [55.3781, -3.4360],
  'Germany': [51.1657, 10.4515],
  'France': [46.2276, 2.2137],
  'Spain': [40.4637, -3.7492],
  'Italy': [41.8719, 12.5674],
  'Netherlands': [52.1326, 5.2913],
  'Belgium': [50.5039, 4.4699],
  'Poland': [51.9194, 19.1451],
  'Czech Republic': [49.8175, 15.4730],
  'Austria': [47.5162, 14.5501],
  'Switzerland': [46.8182, 8.2275],
  'Sweden': [60.1282, 18.6435],
  'Norway': [60.4720, 8.4689],
  'Denmark': [56.2639, 9.5018],
  'Finland': [61.9241, 25.7482],
  'Greece': [39.0742, 21.8243],
  'Portugal': [39.3999, -8.2245],
  'Ireland': [53.4129, -8.2439],
  'Canada': [56.1304, -106.3468],
  'Australia': [-25.2744, 133.7751],
  'Japan': [36.2048, 138.2529],
  'China': [35.8617, 104.1954],
  'India': [20.5937, 78.9629],
  'Brazil': [-14.2350, -51.9253],
  'Mexico': [23.6345, -102.5528],
  'Argentina': [-38.4161, -63.6167],
  'South Africa': [-28.4793, 24.0], // Geographic center of South Africa
  'Egypt': [26.0975, 30.0444],
  'United Arab Emirates': [23.4241, 53.8478],
  'Singapore': [1.3521, 103.8198],
  'Hong Kong': [22.3193, 114.1694],
  'South Korea': [35.9078, 127.7669],
  'Thailand': [15.8700, 100.9925],
  'Philippines': [12.8797, 121.7740],
  'Indonesia': [-0.7893, 113.9213],
  'Malaysia': [4.2105, 101.9758],
  'Vietnam': [14.0583, 108.2772],
  'New Zealand': [40.9006, 174.8860],
  'Chile': [-35.6751, -71.5430],
  'Colombia': [4.5709, -74.2973],
  'Peru': [-9.1900, -75.0152],
  'Turkey': [38.9637, 35.2433],
  'Israel': [31.0461, 34.8516],
  'Saudi Arabia': [23.8859, 45.0792],
  'Russia': [61.5240, 105.3188],
  'Ukraine': [48.3794, 31.1656],
  'Bulgaria': [42.7339, 25.4858],
  'Croatia': [45.1000, 15.2000],
  'Hungary': [47.1625, 19.5033],
  'Slovakia': [48.6690, 19.6990],
  'Slovenia': [46.1512, 14.9955],
  'Estonia': [58.5953, 25.0136],
  'Latvia': [56.8796, 24.6032],
  'Lithuania': [55.1694, 23.8813],
  'Luxembourg': [49.8153, 6.1296],
  'Iceland': [64.9631, -19.0208],
}

const lightThemes = ['cool-mist', 'light', 'executive-gray', 'professional-white', 'warm-paper', 'soft-dawn']

type MarkerEntry =
  | {
      kind: 'office'
      office: Office
      position: [number, number]
    }
  | {
      kind: 'country'
      country: string
      normalized: string
      offices: Office[]
      position: [number, number]
    }

const hasCoordinates = (office: Office) => (
  typeof office.latitude === 'number' &&
  typeof office.longitude === 'number' &&
  Number.isFinite(office.latitude) &&
  Number.isFinite(office.longitude)
)

export default function MapView({ offices, officesByCountry, onCountryClick }: MapViewProps) {
  const mounted = useIsClient()
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerLayerRef = useRef<L.LayerGroup | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const onCountryClickRef = useRef(onCountryClick)
  const { resolvedTheme } = useTheme()

  // Determine if theme is dark based on theme name
  const isDark = !lightThemes.includes(resolvedTheme || '')
  const mapThemeKey = isDark ? 'dark' : 'light'
  
  // Use Carto Positron for light themes and Carto Dark Matter for dark themes
  const tileUrl = isDark
    ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png' // Carto Dark Matter
    : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png' // Carto Positron
  const tileAttribution = '' // Attribution removed as requested

  const markerEntries = useMemo<MarkerEntry[]>(() => {
    const officeMarkers: MarkerEntry[] = offices.flatMap((office) =>
      hasCoordinates(office)
        ? [{
        kind: 'office',
        office,
        position: [office.latitude as number, office.longitude as number] as [number, number],
          }]
        : []
    )

    const fallbackMarkers: MarkerEntry[] = []
    for (const [country, countryOffices] of Object.entries(officesByCountry)) {
      const officesWithoutCoordinates = countryOffices.filter((office) => !hasCoordinates(office))
      if (officesWithoutCoordinates.length === 0) continue

      const normalized = normalizeCountry(country)
      const position = countryCoordinates[normalized] || ([20, 0] as [number, number])
      fallbackMarkers.push({
        kind: 'country' as const,
        country,
        normalized,
        offices: officesWithoutCoordinates,
        position,
      })
    }

    return [...officeMarkers, ...fallbackMarkers]
  }, [offices, officesByCountry])

  const positions = useMemo(
    () => markerEntries.map((m) => m.position),
    [markerEntries]
  )

  useEffect(() => {
    onCountryClickRef.current = onCountryClick
  }, [onCountryClick])

  useEffect(() => {
    if (!mounted || !mapContainerRef.current) return

    const container = mapContainerRef.current as HTMLDivElement & { _leaflet_id?: number }
    delete container._leaflet_id

    const map = L.map(container, {
      center: [20, 0],
      zoom: 4.5,
      scrollWheelZoom: true,
      minZoom: 2,
      maxZoom: 18,
      attributionControl: false,
    })
    mapRef.current = map
    markerLayerRef.current = L.layerGroup().addTo(map)

    window.requestAnimationFrame(() => {
      map.invalidateSize()
    })

    return () => {
      try {
        markerLayerRef.current?.clearLayers()
        markerLayerRef.current = null
        tileLayerRef.current?.remove()
        tileLayerRef.current = null
        map.off()
        map.remove()
      } finally {
        if (mapRef.current === map) {
          mapRef.current = null
        }
        delete container._leaflet_id
      }
    }
  }, [mounted])

  useEffect(() => {
    const container = mapContainerRef.current
    if (!mounted || !container || typeof ResizeObserver === 'undefined') return

    let frame = 0
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => mapRef.current?.invalidateSize({ pan: false }))
    })
    observer.observe(container)

    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(frame)
    }
  }, [mounted])

  useEffect(() => {
    const map = mapRef.current
    if (!mounted || !map) return

    if (tileLayerRef.current) {
      tileLayerRef.current.remove()
    }
    tileLayerRef.current = L.tileLayer(tileUrl, {
      attribution: tileAttribution,
    }).addTo(map)
  }, [isDark, mounted, tileAttribution, tileUrl])

  useEffect(() => {
    const map = mapRef.current
    const markerLayer = markerLayerRef.current
    if (!mounted || !map || !markerLayer) return

    markerLayer.clearLayers()

    markerEntries.forEach((entry) => {
      const popupContent = document.createElement('div')
      popupContent.className = 'min-w-[180px] p-2'

      const title = document.createElement('div')
      title.className = 'font-semibold mb-2'
      title.textContent = entry.kind === 'office' ? entry.office.name : entry.country

      const detail = document.createElement('div')
      detail.className = 'text-sm text-muted-foreground mb-2'

      if (entry.kind === 'office') {
        detail.textContent = entry.office.address || entry.office.country || 'Office location'
      } else {
        detail.textContent = `${entry.offices.length} office${entry.offices.length !== 1 ? 's' : ''} without precise coordinates`
      }

      popupContent.append(title, detail)

      const country = entry.kind === 'office' ? entry.office.country : entry.country
      if (country) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'text-xs text-primary hover:underline'
        button.textContent = entry.kind === 'office' ? 'View country offices' : 'View offices'
        button.onclick = () => onCountryClickRef.current(country)
        popupContent.append(button)
      }

      const markerLabel = entry.kind === 'office'
        ? `Office: ${entry.office.name}`
        : `Offices in ${entry.country}`
      markerLayer.addLayer(L.marker(entry.position, {
        icon: officePinIcon,
        title: markerLabel,
        alt: markerLabel,
      }).bindPopup(popupContent))
    })

    map.invalidateSize()
    if (positions.length === 0) {
      map.setView([20, 0], 4.5)
    } else {
      const bounds = L.latLngBounds(positions)
      const southWest = bounds.getSouthWest()
      const northEast = bounds.getNorthEast()
      const clampedSouth = Math.max(southWest.lat, -60)
      const clampedNorth = Math.min(northEast.lat, 80)
      const constrainedBounds = L.latLngBounds(
        [clampedSouth, southWest.lng],
        [clampedNorth, northEast.lng]
      )
      map.fitBounds(constrainedBounds, {
        padding: [10, 10],
        maxZoom: 8,
      })
    }
  }, [markerEntries, mounted, positions])

  if (!mounted) {
    return (
      <Card>
        <CardContent className="py-12">
          <div className="text-center text-muted-foreground">
            <Building2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm">Loading map...</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="absolute inset-0 h-full w-full">
      <div ref={mapContainerRef} className="h-full w-full" />
    </div>
  )
}
