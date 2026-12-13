'use client'

import { useState, useMemo } from 'react'
import { useSession } from 'next-auth/react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Buildings, ListBullets, MapTrifold, PencilSimple, Plus, Trash, X } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AddressSuggestions } from '@/components/offices/address-suggestions'
import dynamic from 'next/dynamic'
import countryList from 'country-list'

// Dynamically import Map component to avoid SSR issues
const MapView = dynamic(() => import('@/components/offices/map-view'), { ssr: false })

const Building2 = Buildings
const Edit = PencilSimple
const ListIcon = ListBullets
const Map = MapTrifold
const Trash2 = Trash

interface Office {
  id: string
  name: string
  country?: string | null
  address?: string | null
  latitude?: number | null
  longitude?: number | null
  geocodedAddress?: string | null
  addressPlaceId?: string | null
  officeManager?: string | null
  contactNumber?: string | null
}

interface AddressSuggestion {
  id: string
  displayName: string
  latitude: number
  longitude: number
  category?: string | null
  type?: string | null
  city?: string | null
  country?: string | null
  postcode?: string | null
}

const createEmptyOfficeFormData = () => ({
  name: '',
  country: '',
  address: '',
  latitude: null as number | null,
  longitude: null as number | null,
  geocodedAddress: '',
  addressPlaceId: '',
  officeManager: '',
  contactNumber: '',
})

function useOfficesPage() {
  const { data: session } = useSession()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [editingOffice, setEditingOffice] = useState<Office | null>(null)
  const [formData, setFormData] = useState(createEmptyOfficeFormData)
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list')
  const [countrySearch, setCountrySearch] = useState('')
  const [showCountryDropdown, setShowCountryDropdown] = useState(false)
  const [showAddressDropdown, setShowAddressDropdown] = useState(false)
  const [selectedCountryModal, setSelectedCountryModal] = useState<string | null>(null)
  const [countryOfficesModal, setCountryOfficesModal] = useState<Office[]>([])

  const { data: offices = [], isLoading: loading, refetch: refetchOffices } = useQuery<Office[]>({
    queryKey: ['offices'],
    queryFn: async () => {
      const res = await fetch('/api/offices')
      if (!res.ok) {
        console.error('Failed to fetch offices:', res.statusText)
        return []
      }

      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
  })

  const addressSearchParams = useMemo(() => {
    const addressQuery = formData.address.trim()
    if (!open || !showAddressDropdown || addressQuery.length < 3) return null

    const params = new URLSearchParams({ q: addressQuery })
    if (formData.country) {
      params.set('country', formData.country)
    }
    return params.toString()
  }, [formData.address, formData.country, open, showAddressDropdown])

  const { data: addressSuggestions = [], isFetching: addressSearchLoading } = useQuery<AddressSuggestion[]>({
    queryKey: ['address-suggestions', addressSearchParams],
    enabled: Boolean(addressSearchParams),
    queryFn: async () => {
      const res = await fetch(`/api/geocoding/address?${addressSearchParams}`)
      if (!res.ok) return []

      const data = await res.json()
      return Array.isArray(data.results) ? data.results : []
    },
  })

  // Check if current user can manage offices
  const canManageOffices = (session?.user as any)?.canManageOffices === true

  const resetOfficeForm = () => {
    setEditingOffice(null)
    setFormData(createEmptyOfficeFormData())
    setCountrySearch('')
    setShowCountryDropdown(false)
    setShowAddressDropdown(false)
  }

  const openCreateOfficeDialog = () => {
    resetOfficeForm()
    setOpen(true)
  }

  const handleOfficeDialogOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) {
      resetOfficeForm()
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const url = editingOffice ? `/api/offices/${editingOffice.id}` : '/api/offices'
      const method = editingOffice ? 'PUT' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          country: formData.country || null,
          address: formData.address || null,
          latitude: formData.latitude,
          longitude: formData.longitude,
          geocodedAddress: formData.geocodedAddress || null,
          addressPlaceId: formData.addressPlaceId || null,
          officeManager: formData.officeManager || null,
          contactNumber: formData.contactNumber || null,
        }),
      })

      if (res.ok) {
        setOpen(false)
        resetOfficeForm()
        void refetchOffices()
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('officesChanged'))
        }
        toast.showSuccess(editingOffice ? 'Office updated successfully' : 'Office created successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save office')
      }
    } catch (error) {
      console.error('Failed to save office:', error)
      toast.showError('Failed to save office')
    }
  }

  const handleDelete = async (id: string) => {
    toast.showConfirm(
      'Are you sure you want to delete this office? This action cannot be undone if the office has associated data.',
      async () => {
        try {
          const res = await fetch(`/api/offices/${id}`, { method: 'DELETE' })
          if (res.ok) {
            toast.showSuccess('Office deleted successfully')
            void refetchOffices()
            // Dispatch event to notify other components
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('officesChanged'))
            }
          } else {
            const error = await res.json()
            toast.showError(error.error || 'Failed to delete office')
          }
        } catch (error) {
          console.error('Failed to delete office:', error)
          toast.showError('Failed to delete office')
        }
      }
    )
  }

  const handleEdit = (office: Office) => {
    setEditingOffice(office)
    setFormData({
      name: office.name,
      country: office.country || '',
      address: office.address || '',
      latitude: office.latitude ?? null,
      longitude: office.longitude ?? null,
      geocodedAddress: office.geocodedAddress || '',
      addressPlaceId: office.addressPlaceId || '',
      officeManager: office.officeManager || '',
      contactNumber: office.contactNumber || '',
    })
    setCountrySearch(office.country || '')
    setShowAddressDropdown(false)
    setOpen(true)
  }

  // Get all country names
  const allCountries = useMemo(() => Object.values(countryList.getNames()).sort(), [])

  // Filter countries based on search
  const filteredCountries = useMemo(() => {
    if (!countrySearch) return allCountries.slice(0, 10)
    const search = countrySearch.toLowerCase()
    return allCountries.filter(country => country.toLowerCase().includes(search)).slice(0, 10)
  }, [countrySearch, allCountries])

  // Group offices by country for map
  const officesByCountry = useMemo(() => {
    const grouped: Record<string, Office[]> = {}
    offices.forEach(office => {
      const country = office.country || 'Unknown'
      if (!grouped[country]) {
        grouped[country] = []
      }
      grouped[country].push(office)
    })
    return grouped
  }, [offices])

  const handleCountrySelect = (country: string) => {
    const countryChanged = country !== formData.country
    setFormData({
      ...formData,
      country,
      latitude: countryChanged ? null : formData.latitude,
      longitude: countryChanged ? null : formData.longitude,
      geocodedAddress: countryChanged ? '' : formData.geocodedAddress,
      addressPlaceId: countryChanged ? '' : formData.addressPlaceId,
    })
    setCountrySearch(country)
    setShowCountryDropdown(false)
  }

  const handleAddressChange = (address: string) => {
    setFormData({
      ...formData,
      address,
      latitude: null,
      longitude: null,
      geocodedAddress: '',
      addressPlaceId: '',
    })
    setShowAddressDropdown(true)
  }

  const handleAddressSuggestionSelect = (suggestion: AddressSuggestion) => {
    setFormData({
      ...formData,
      country: formData.country || suggestion.country || '',
      address: suggestion.displayName,
      latitude: suggestion.latitude,
      longitude: suggestion.longitude,
      geocodedAddress: suggestion.displayName,
      addressPlaceId: suggestion.id,
    })
    if (suggestion.country && !formData.country) {
      setCountrySearch(suggestion.country)
    }
    setShowAddressDropdown(false)
  }

  const handleCountryModalOpen = (country: string) => {
    setSelectedCountryModal(country)
    setCountryOfficesModal(officesByCountry[country] || [])
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <p className="text-center text-muted-foreground py-8">Loading offices...</p>
      </div>
    )
  }

  // For map view, use full-page layout; for list view, use container layout
  if (viewMode === 'map') {
    return (
      <div className="flex min-h-[calc(100dvh-220px)] flex-col overflow-hidden rounded-lg border border-border/80 bg-background shadow-sm lg:fixed lg:inset-x-0 lg:bottom-0 lg:top-16 lg:z-20 lg:left-[var(--ui-sidebar-current-width)] lg:min-h-0 lg:rounded-none lg:border-0 lg:shadow-none lg:transition-[left] lg:duration-200">
        <div className="z-10 flex-shrink-0 border-b border-border/80 bg-card/95 px-4 py-3 shadow-sm backdrop-blur lg:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight">Office management</h1>
              <p className="mt-0.5 text-xs text-muted-foreground">Manage system offices and locations.</p>
            </div>
            <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
              <div className="flex items-center gap-1 rounded-md border border-border/80 bg-muted/20 p-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setViewMode('list')}
                  className="h-8"
                >
                  <ListIcon className="h-4 w-4 mr-1.5" />
                  List
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => setViewMode('map')}
                  className="h-8"
                >
                  <Map className="h-4 w-4 mr-1.5" />
                  Map
                </Button>
              </div>
              {canManageOffices && (
                <Button size="sm" onClick={openCreateOfficeDialog}>
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                  Add Office
                </Button>
              )}
            </div>
          </div>
        </div>
        
        {/* Map - takes remaining space */}
        <div className="relative h-[420px] min-h-[420px] w-full flex-1 overflow-hidden lg:h-auto lg:min-h-0">
          <MapView
            offices={offices}
            officesByCountry={officesByCountry}
            onCountryClick={handleCountryModalOpen}
          />
        </div>

        {/* Country Offices Modal */}
        <Dialog open={!!selectedCountryModal} onOpenChange={(open) => {
          if (!open) setSelectedCountryModal(null)
        }}>
          <DialogContent className="w-[calc(100vw-1rem)] max-w-lg p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle>Offices in {selectedCountryModal}</DialogTitle>
              <DialogDescription>
                {countryOfficesModal.length} office{countryOfficesModal.length !== 1 ? 's' : ''} in this country
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 max-h-[400px] overflow-y-auto">
              {countryOfficesModal.map((office) => (
                <div
                  key={office.id}
                  className="flex items-center justify-between gap-3 p-3 border rounded-md hover:bg-muted/50 transition-colors"
                >
                  <span className="font-medium">{office.name}</span>
                  {canManageOffices && (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit ${office.name}`}
                        onClick={() => {
                          setSelectedCountryModal(null)
                          handleEdit(office)
                        }}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${office.name}`}
                        onClick={() => handleDelete(office.id)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={open} onOpenChange={handleOfficeDialogOpenChange}>
          <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-md !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl p-4 sm:p-6">
            <DialogHeader className="pb-3">
              <DialogTitle className="text-base font-semibold">{editingOffice ? 'Edit Office' : 'Add Office'}</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {editingOffice ? 'Update office details' : 'Create a new office location'}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="office-name" className="text-sm">Office Name</Label>
                <Input
                  id="office-name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                  placeholder="e.g., Romania, Malta, Gibraltar"
                  maxLength={255}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="office-country" className="text-sm">Country</Label>
                <div className="relative">
                  <Input
                    id="office-country"
                    value={countrySearch}
                    onChange={(e) => {
                      setCountrySearch(e.target.value)
                      setShowCountryDropdown(true)
                      if (e.target.value !== formData.country) {
                        setFormData({ ...formData, country: '', latitude: null, longitude: null, geocodedAddress: '', addressPlaceId: '' })
                      }
                    }}
                    onFocus={() => setShowCountryDropdown(true)}
                    placeholder="Search and select country..."
                  />
                  {countrySearch && formData.country && (
                    <button
                      type="button"
                      aria-label="Clear selected country"
                      onClick={() => {
                        setCountrySearch('')
                        setFormData({ ...formData, country: '', latitude: null, longitude: null, geocodedAddress: '', addressPlaceId: '' })
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2"
                    >
                      <X className="h-4 w-4 text-muted-foreground" />
                    </button>
                  )}
                  {showCountryDropdown && filteredCountries.length > 0 && (
                    <div className="absolute z-50 w-full mt-1 bg-background border border-border rounded-md shadow-lg max-h-[200px] overflow-y-auto">
                      {filteredCountries.map((country) => (
                        <button
                          key={country}
                          type="button"
                          onClick={() => handleCountrySelect(country)}
                          className="w-full text-left px-3 py-2 hover:bg-muted transition-colors text-sm"
                        >
                          {country}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="office-address" className="text-sm">
                  Address <span className="text-muted-foreground text-xs font-normal">(Optional)</span>
                </Label>
                <div className="relative">
                  <Input
                    id="office-address"
                    value={formData.address}
                    onChange={(e) => handleAddressChange(e.target.value)}
                    onFocus={() => {
                      if (formData.address.trim().length >= 3) {
                        setShowAddressDropdown(true)
                      }
                    }}
                    onBlur={() => window.setTimeout(() => setShowAddressDropdown(false), 120)}
                    placeholder="e.g., Calea Victoriei 145, Bucharest"
                    maxLength={500}
                  />
                  <AddressSuggestions
                    loading={addressSearchLoading}
                    open={showAddressDropdown}
                    suggestions={addressSuggestions}
                    onSelect={handleAddressSuggestionSelect}
                  />
                </div>
                {formData.latitude !== null && formData.longitude !== null && (
                  <p className="text-xs text-muted-foreground">
                    Pin selected at {formData.latitude.toFixed(5)}, {formData.longitude.toFixed(5)}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="office-manager" className="text-sm">
                  Office Manager <span className="text-muted-foreground text-xs font-normal">(Optional)</span>
                </Label>
                <Input
                  id="office-manager"
                  value={formData.officeManager}
                  onChange={(e) => setFormData({ ...formData, officeManager: e.target.value })}
                  placeholder="e.g., John Doe"
                  maxLength={255}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="office-contact" className="text-sm">
                  Contact Number <span className="text-muted-foreground text-xs font-normal">(Optional)</span>
                </Label>
                <Input
                  id="office-contact"
                  value={formData.contactNumber}
                  onChange={(e) => setFormData({ ...formData, contactNumber: e.target.value })}
                  placeholder="e.g., +1 (555) 123-4567"
                  maxLength={50}
                />
              </div>
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" size="sm" onClick={() => handleOfficeDialogOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">Save</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Office management</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">Manage system offices and locations.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-border/80 bg-muted/20 p-1">
            <Button
              variant="default"
              size="sm"
              onClick={() => setViewMode('list')}
              className="h-8"
            >
              <ListIcon className="h-4 w-4 mr-1.5" />
              List
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setViewMode('map')}
              className="h-8"
            >
              <Map className="h-4 w-4 mr-1.5" />
              Map
            </Button>
          </div>
          {canManageOffices && (
            <Button size="sm" onClick={openCreateOfficeDialog}>
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              Add Office
            </Button>
          )}
        </div>
      </div>

          {offices.length === 0 ? (
            <Card className="border-border/80 bg-card shadow-sm">
              <CardContent className="py-12">
                <div className="text-center text-muted-foreground">
                  <Building2 className="h-12 w-12 mx-auto mb-3 opacity-50" />
                  <p className="text-sm font-medium">No offices yet</p>
                  <p className="text-xs mt-1">Create your first office to get started</p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="flex items-center justify-between border-t border-border/70 pt-3">
                <div>
                  <h2 className="text-base font-semibold">Offices</h2>
                  <p className="text-xs text-muted-foreground">
                    {offices.length} office{offices.length !== 1 ? 's' : ''} found
                  </p>
                </div>
              </div>
                <div className="space-y-2 md:hidden">
                  {offices.map((office) => (
                    <div key={office.id} className="rounded-lg border bg-card p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{office.name}</div>
                          <div className="text-xs text-muted-foreground">{office.country || 'Country not specified'}</div>
                        </div>
                        {canManageOffices && (
                          <div className="flex shrink-0 items-center gap-1">
                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={`Edit ${office.name}`} onClick={() => handleEdit(office)}>
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={`Delete ${office.name}`} onClick={() => handleDelete(office.id)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        )}
                      </div>
                      <div className="mt-3 space-y-1 text-xs text-muted-foreground">
                        <div className="break-words">{office.address || 'No address'}</div>
                        <div className="break-words">Manager: {office.officeManager || '-'}</div>
                        <div className="font-mono">{office.contactNumber || '-'}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden overflow-hidden rounded-md border border-border/80 md:block">
                  <Table className="table-fixed">
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-[18%] text-xs font-medium">Name</TableHead>
                        <TableHead className="w-[14%] text-xs font-medium">Country</TableHead>
                        <TableHead className="w-[28%] text-xs font-medium">Address</TableHead>
                        <TableHead className="w-[16%] text-xs font-medium">Office manager</TableHead>
                        <TableHead className="w-[14%] text-xs font-medium">Contact</TableHead>
                        <TableHead className="w-[10%] text-right text-xs font-medium">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {offices.map((office) => (
                        <TableRow key={office.id}>
                          <TableCell className="font-medium">{office.name}</TableCell>
                          <TableCell>{office.country || 'Not specified'}</TableCell>
                          <TableCell>{office.address || '-'}</TableCell>
                          <TableCell>{office.officeManager || '-'}</TableCell>
                          <TableCell>{office.contactNumber || '-'}</TableCell>
                          <TableCell className="text-right">
                            {canManageOffices && (
                              <div className="flex items-center justify-end gap-2">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Edit ${office.name}`}
                                  onClick={() => handleEdit(office)}
                                >
                                  <Edit className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Delete ${office.name}`}
                                  onClick={() => handleDelete(office.id)}
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
            </>
      )}

      {/* Country Offices Modal */}
      <Dialog open={!!selectedCountryModal} onOpenChange={(open) => {
        if (!open) setSelectedCountryModal(null)
      }}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-lg p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Offices in {selectedCountryModal}</DialogTitle>
            <DialogDescription>
              {countryOfficesModal.length} office{countryOfficesModal.length !== 1 ? 's' : ''} in this country
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[400px] overflow-y-auto">
            {countryOfficesModal.map((office) => (
              <div
                key={office.id}
                className="flex items-center justify-between p-3 border rounded-md hover:bg-muted/50 transition-colors"
              >
                <span className="font-medium">{office.name}</span>
                {canManageOffices && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit ${office.name}`}
                      onClick={() => {
                        setSelectedCountryModal(null)
                        handleEdit(office)
                      }}
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${office.name}`}
                      onClick={() => handleDelete(office.id)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={handleOfficeDialogOpenChange}>
        <DialogContent className="!fixed !bottom-4 !left-auto !right-4 !top-4 !w-[calc(100vw-2rem)] !max-w-md !translate-x-0 !translate-y-0 overflow-y-auto rounded-xl p-4 sm:p-6">
          <DialogHeader className="pb-3">
            <DialogTitle className="text-base font-semibold">{editingOffice ? 'Edit Office' : 'Add Office'}</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {editingOffice ? 'Update office details' : 'Create a new office location'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="office-name" className="text-sm">Office Name</Label>
              <Input
                id="office-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                placeholder="e.g., Romania, Malta, Gibraltar"
                maxLength={255}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="office-country" className="text-sm">Country</Label>
              <div className="relative">
                <Input
                  id="office-country"
                  value={countrySearch}
                  onChange={(e) => {
                    setCountrySearch(e.target.value)
                    setShowCountryDropdown(true)
                    if (e.target.value !== formData.country) {
                      setFormData({ ...formData, country: '', latitude: null, longitude: null, geocodedAddress: '', addressPlaceId: '' })
                    }
                  }}
                  onFocus={() => setShowCountryDropdown(true)}
                  placeholder="Search and select country..."
                />
                {countrySearch && formData.country && (
                  <button
                    type="button"
                    aria-label="Clear selected country"
                    onClick={() => {
                      setCountrySearch('')
                      setFormData({ ...formData, country: '', latitude: null, longitude: null, geocodedAddress: '', addressPlaceId: '' })
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2"
                  >
                    <X className="h-4 w-4 text-muted-foreground" />
                  </button>
                )}
                {showCountryDropdown && filteredCountries.length > 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-background border border-border rounded-md shadow-lg max-h-[200px] overflow-y-auto">
                    {filteredCountries.map((country) => (
                      <button
                        key={country}
                        type="button"
                        onClick={() => handleCountrySelect(country)}
                        className="w-full text-left px-3 py-2 hover:bg-muted transition-colors text-sm"
                      >
                        {country}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="office-address" className="text-sm">
                Address <span className="text-muted-foreground text-xs font-normal">(Optional)</span>
              </Label>
              <div className="relative">
                <Input
                  id="office-address"
                  value={formData.address}
                  onChange={(e) => handleAddressChange(e.target.value)}
                  onFocus={() => {
                    if (formData.address.trim().length >= 3) {
                      setShowAddressDropdown(true)
                    }
                  }}
                  onBlur={() => window.setTimeout(() => setShowAddressDropdown(false), 120)}
                  placeholder="e.g., Calea Victoriei 145, Bucharest"
                  maxLength={500}
                />
                <AddressSuggestions
                  loading={addressSearchLoading}
                  open={showAddressDropdown}
                  suggestions={addressSuggestions}
                  onSelect={handleAddressSuggestionSelect}
                />
              </div>
              {formData.latitude !== null && formData.longitude !== null && (
                <p className="text-xs text-muted-foreground">
                  Pin selected at {formData.latitude.toFixed(5)}, {formData.longitude.toFixed(5)}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="office-manager" className="text-sm">
                Office Manager <span className="text-muted-foreground text-xs font-normal">(Optional)</span>
              </Label>
              <Input
                id="office-manager"
                value={formData.officeManager}
                onChange={(e) => setFormData({ ...formData, officeManager: e.target.value })}
                placeholder="e.g., John Doe"
                maxLength={255}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="office-contact" className="text-sm">
                Contact Number <span className="text-muted-foreground text-xs font-normal">(Optional)</span>
              </Label>
              <Input
                id="office-contact"
                value={formData.contactNumber}
                onChange={(e) => setFormData({ ...formData, contactNumber: e.target.value })}
                placeholder="e.g., +1 (555) 123-4567"
                maxLength={50}
              />
            </div>
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => handleOfficeDialogOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">Save</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function OfficesPage() {
  return useOfficesPage()
}
