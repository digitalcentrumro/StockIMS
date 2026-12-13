'use client'

import { Check } from '@phosphor-icons/react'

export function WizardStepIndicator({ steps, currentIndex }: { steps: string[]; currentIndex: number }) {
  return (
    <nav aria-label="Workflow progress" className="w-full overflow-hidden pb-1">
      <ol className="flex w-full min-w-0 items-start justify-center">
        {steps.map((label, index) => {
          const completed = index < currentIndex
          const current = index === currentIndex
          return (
            <li key={label} className="flex min-w-0 flex-1 items-start">
              {index > 0 ? <div aria-hidden className={`mt-4 min-w-1 flex-1 ${index <= currentIndex ? 'bg-primary' : 'bg-border'}`} /> : null}
              <div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center sm:w-36 sm:flex-none">
                <div aria-current={current ? 'step' : undefined} className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold ${completed ? 'border-primary bg-primary text-primary-foreground' : current ? 'border-primary bg-primary/10 text-primary ring-4 ring-primary/10' : 'border-border bg-background text-muted-foreground'}`}>
                  {completed ? <Check className="h-4 w-4" weight="bold" /> : index + 1}
                </div>
                <span className={`max-w-full break-words text-xs leading-4 ${current ? 'font-semibold text-foreground' : completed ? 'text-foreground' : 'text-muted-foreground'}`}>{label}</span>
              </div>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
