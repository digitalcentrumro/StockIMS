import { CopyButton } from '@/components/ui/copy-button'

export function InlineCopy({ text }: { text: string }) {
  return (
    <span onClick={(event) => event.stopPropagation()}>
      <CopyButton text={text} variant="ghost" size="icon" className="h-7 w-7 opacity-60 hover:opacity-100" />
    </span>
  )
}
