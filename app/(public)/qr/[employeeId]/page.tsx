import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'

async function qrCodesEnabled() {
  const integration = await prisma.integration.findUnique({
    where: { name: 'qr_protection' },
    select: { enabled: true },
  })

  return integration?.enabled !== false
}

export default async function EmployeeQrGatewayPage({
  params,
}: {
  params: Promise<{ employeeId: string }>
}) {
  const { employeeId } = await params

  if (await qrCodesEnabled()) {
    redirect(`/employees?selected=${encodeURIComponent(employeeId)}`)
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <section className="max-w-md rounded-lg border border-border bg-card p-6 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-card-foreground">QR codes are disabled</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This workspace has disabled QR code access. Sign in to StockIMS and open the employee profile from the
          Employees page.
        </p>
      </section>
    </main>
  )
}
