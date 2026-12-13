import * as React from "react"
import { Calendar } from "@phosphor-icons/react"
import { Input } from "./input"
import { cn } from "@/lib/utils"

export interface DateInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: string
  onChange: (value: string) => void
}

const formatToDisplay = (value: string) => {
  if (!value) return ""
  const [year, month, day] = value.split("-")
  if (!year || !month || !day) return ""
  return `${day}/${month}/${year}`
}

const parseFromDisplay = (value: string) => {
  const parts = value.split("/")
  if (parts.length !== 3) return null
  const [dayStr, monthStr, yearStr] = parts
  const day = Number(dayStr)
  const month = Number(monthStr)
  const year = Number(yearStr)
  if (!day || !month || !year) return null
  if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900) return null
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return iso
}

const DateInput = React.forwardRef<HTMLInputElement, DateInputProps>(
  ({ value, onChange, className, placeholder = "dd/mm/yyyy", ...props }, ref) => {
    const [displayState, setDisplayState] = React.useState({
      sourceValue: "",
      displayValue: "",
    })
    const pickerRef = React.useRef<HTMLInputElement>(null)

    if (displayState.sourceValue !== value) {
      setDisplayState({
        sourceValue: value,
        displayValue: formatToDisplay(value),
      })
    }

    const displayValue = displayState.sourceValue === value
      ? displayState.displayValue
      : formatToDisplay(value)

    const commitValue = (nextValue: string) => {
      if (!nextValue) {
        onChange("")
        return
      }
      const parsed = parseFromDisplay(nextValue)
      if (parsed) {
        onChange(parsed)
      }
    }

    return (
      <div className="relative">
        <Input
          ref={ref}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={placeholder}
          value={displayValue}
          onChange={(event) => {
            const nextValue = event.target.value
            setDisplayState({ sourceValue: value, displayValue: nextValue })
            if (nextValue.length === 10) {
              commitValue(nextValue)
            } else if (!nextValue) {
              onChange("")
            }
          }}
          onBlur={(event) => {
            const nextValue = event.target.value
            if (nextValue && !parseFromDisplay(nextValue)) {
              setDisplayState({ sourceValue: value, displayValue: formatToDisplay(value) })
              return
            }
            commitValue(nextValue)
          }}
          className={cn("pr-10", className)}
          {...props}
        />
        <input
          ref={pickerRef}
          type="date"
          aria-label={props["aria-label"] ? `${props["aria-label"]} picker` : "Date picker"}
          tabIndex={-1}
          value={value}
          onChange={(event) => {
            const nextValue = event.target.value
            onChange(nextValue)
          }}
          className="absolute inset-0 h-full w-full opacity-0 pointer-events-none"
        />
        <button
          type="button"
          aria-label="Open calendar"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          onClick={() => {
            const picker = pickerRef.current as HTMLInputElement & { showPicker?: () => void }
            if (picker?.showPicker) {
              picker.showPicker()
              return
            }
            picker?.focus()
            picker?.click()
          }}
        >
          <Calendar className="h-4 w-4" />
        </button>
      </div>
    )
  }
)

DateInput.displayName = "DateInput"

export { DateInput }
