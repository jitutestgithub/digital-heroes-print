/** Shown while a route's data loads, so navigation never looks frozen. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16" role="status" aria-label="Loading">
      <div className="h-4 w-32 animate-pulse rounded bg-paper2" />
      <div className="mt-4 h-10 w-2/3 animate-pulse rounded bg-paper2" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => <div key={i} className="h-44 animate-pulse rounded-xl bg-paper2" />)}
      </div>
    </div>
  );
}
