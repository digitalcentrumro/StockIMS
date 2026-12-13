export default function EquipmentQrPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <section className="max-w-md rounded-lg border border-border bg-card p-6 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-card-foreground">Public equipment QR access is disabled</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in to StockIMS and open the equipment record from Inventory to view equipment details.
        </p>
      </section>
    </main>
  )
}
