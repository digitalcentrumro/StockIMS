import { redirect } from 'next/navigation'

export default function TrackedEmployeesPage() {
  redirect('/employees?tab=tracked')
}
