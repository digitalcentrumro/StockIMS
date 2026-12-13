import { redirect } from 'next/navigation'

export default async function QRDisplayPage({
  params,
}: {
  params: Promise<{ employeeId: string }>
}) {
  const { employeeId } = await params
  redirect(`/qr/${encodeURIComponent(employeeId)}`)
}
