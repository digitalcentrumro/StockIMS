'use client'

interface AddressSuggestionItem {
  id: string
  displayName: string
  latitude: number
  longitude: number
  city?: string | null
  country?: string | null
  postcode?: string | null
}

interface AddressSuggestionsProps {
  loading: boolean
  open: boolean
  suggestions: AddressSuggestionItem[]
  onSelect: (suggestion: AddressSuggestionItem) => void
}

export function AddressSuggestions({
  loading,
  open,
  suggestions,
  onSelect,
}: AddressSuggestionsProps) {
  if (!open || (!loading && suggestions.length === 0)) {
    return null
  }

  return (
    <div className="absolute z-50 mt-1 max-h-[220px] w-full overflow-y-auto rounded-md border border-border bg-background shadow-lg">
      {loading ? (
        <div className="px-3 py-2 text-sm text-muted-foreground">Searching addresses...</div>
      ) : (
        suggestions.map((suggestion) => (
          <button
            key={suggestion.id}
            type="button"
            onMouseDown={(event) => {
              event.preventDefault()
              onSelect(suggestion)
            }}
            className="w-full px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
          >
            <span className="line-clamp-2 text-foreground">{suggestion.displayName}</span>
            {(suggestion.city || suggestion.country || suggestion.postcode) && (
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {[suggestion.city, suggestion.country, suggestion.postcode].filter(Boolean).join(' / ')}
              </span>
            )}
          </button>
        ))
      )}
    </div>
  )
}
