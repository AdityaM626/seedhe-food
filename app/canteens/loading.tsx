export default function CanteensLoading() {
  return (
    <main id="main-content" tabIndex={-1} className="sf-page" aria-busy="true">
      <p role="status" className="text-muted-foreground">Loading canteens…</p>
      <div aria-hidden="true" className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="sf-skeleton h-40" />
        <div className="sf-skeleton h-40" />
      </div>
    </main>
  );
}
