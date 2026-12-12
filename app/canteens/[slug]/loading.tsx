export default function CanteenLoading() {
  return (
    <main id="main-content" tabIndex={-1} className="sf-page" aria-busy="true">
      <p role="status" className="text-muted-foreground">Loading canteen…</p>
      <div aria-hidden="true" className="mt-6 space-y-4">
        <div className="sf-skeleton h-12 w-2/3" />
        <div className="sf-skeleton h-36" />
      </div>
    </main>
  );
}
