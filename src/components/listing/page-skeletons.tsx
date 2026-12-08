import { ListingCardSkeleton } from "./listing-card";

/**
 * Route-level loading states (the `loading.tsx` files under `app/[city]`). Each mirrors the page it stands in for,
 * so content swaps in without the layout jumping. Server components, no JS.
 */

function Bar({ className }: { className: string }) {
  return <div className={`skeleton rounded ${className}`} />;
}

function RailSkeleton({ count = 4 }: { count?: number }) {
  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between px-5 md:px-0">
        <Bar className="h-6 w-48 md:h-7" />
        <Bar className="h-4 w-14" />
      </div>
      <div className="no-scrollbar flex gap-3 overflow-hidden px-5 md:gap-5 md:px-0">
        {Array.from({ length: count }, (_, i) => (
          <ListingCardSkeleton key={i} />
        ))}
      </div>
    </section>
  );
}

function Loading({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <main role="status" aria-busy="true" aria-label="Loading" className={className}>
      {children}
      <span className="sr-only">Loading…</span>
    </main>
  );
}

/** City home: search, category row, hero, then a few rails. */
export function HomeSkeleton() {
  return (
    <Loading className="mx-auto flex max-w-[1280px] flex-col gap-5 pb-8 md:gap-10 md:px-8 md:pt-8">
      <div className="flex flex-col gap-5 px-5 pt-4 md:hidden">
        <div className="flex h-11 items-center justify-between">
          <Bar className="h-9 w-32" />
          <div className="skeleton size-[42px] rounded-full" />
        </div>
        <div className="skeleton h-[50px] rounded-2xl" />
      </div>
      <div className="no-scrollbar -mt-1 flex gap-1.5 overflow-hidden px-5 md:hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex min-w-[60px] flex-none flex-col items-center gap-1.5">
            <div className="skeleton size-14 rounded-[18px]" />
            <Bar className="h-3 w-12" />
          </div>
        ))}
      </div>
      <div className="mx-5 skeleton h-[220px] rounded-[28px] md:mx-0 md:h-[400px]" />
      <div className="grid grid-cols-6 gap-3 max-md:hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skeleton h-[62px] rounded-2xl" />
        ))}
      </div>
      <RailSkeleton />
      <RailSkeleton />
    </Loading>
  );
}

/** Category, sub-category and search pages: title, filter chips, then a grid of feature cards. */
export function BrowseSkeleton() {
  return (
    <Loading className="mx-auto flex max-w-[1280px] flex-col gap-4 pb-8 pt-4 md:px-8 md:pt-8">
      <div className="flex flex-col gap-3 px-5 md:px-0">
        <Bar className="h-8 w-56 md:h-10" />
        <Bar className="h-4 w-72 max-w-full" />
      </div>
      <div className="no-scrollbar flex gap-2 overflow-hidden px-5 md:px-0">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skeleton h-9 w-24 flex-none rounded-full" />
        ))}
      </div>
      <div className="grid gap-x-5 gap-y-7 px-5 pt-2 sm:grid-cols-2 md:px-0 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <ListingCardSkeleton key={i} layout="feature" />
        ))}
      </div>
    </Loading>
  );
}

/** Event and venue pages: hero, title, facts and the sticky price card on desktop. */
export function DetailSkeleton({ short }: { short?: boolean }) {
  return (
    <Loading className="pb-28 md:pb-10">
      <div className="mx-auto grid max-w-[1280px] md:grid-cols-[minmax(0,1fr)_380px] md:gap-10 md:px-8 md:pt-8">
        <div className="flex min-w-0 flex-col">
          <div className={`skeleton w-full ${short ? "h-[230px]" : "h-[300px]"} md:h-auto md:aspect-[16/8] md:rounded-[28px]`} />
          <div className="relative -mt-7 flex flex-col gap-[18px] rounded-t-[28px] bg-ground px-5 pt-[22px] md:mt-6 md:gap-7 md:rounded-none md:px-0 md:pt-0">
            <div className="flex flex-col gap-2.5">
              <div className="flex gap-1.5">
                <div className="skeleton h-[30px] w-16 rounded-[10px]" />
                <div className="skeleton h-[30px] w-20 rounded-[10px]" />
                <div className="skeleton h-[30px] w-12 rounded-[10px]" />
              </div>
              <Bar className="h-8 w-4/5 md:h-12" />
              <Bar className="h-4 w-3/5 max-md:hidden" />
            </div>
            {[0, 1].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="skeleton size-11 flex-none rounded-xl" />
                <div className="flex flex-1 flex-col gap-2">
                  <Bar className="h-4 w-40" />
                  <Bar className="h-3 w-28" />
                </div>
              </div>
            ))}
            <div className="flex flex-col gap-2">
              <Bar className="h-5 w-24" />
              <Bar className="h-3.5 w-full" />
              <Bar className="h-3.5 w-11/12" />
              <Bar className="h-3.5 w-3/4" />
            </div>
          </div>
        </div>
        <aside className="hidden md:block">
          <div className="flex flex-col gap-4 rounded-[24px] border border-line bg-surface p-6">
            <Bar className="h-3 w-20" />
            <Bar className="h-9 w-32" />
            <Bar className="h-4 w-40" />
            <div className="skeleton h-[54px] rounded-2xl" />
          </div>
        </aside>
      </div>
    </Loading>
  );
}
