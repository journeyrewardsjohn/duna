/**
 * The live pages' loading state, in the shape of the answer: the event's
 * name, the section index, then rows. Shown by the route's `loading.tsx`;
 * the shimmer rests under reduced motion (the kit's `td-skel`).
 */
export function LiveSkeleton({ label }: { readonly label: string }) {
  return (
    <main aria-busy="true" className="live-page" id="main" tabIndex={-1}>
      <p className="td-sr" role="status">
        {label}
      </p>
      <div aria-hidden="true" className="site-wrap live-skeleton">
        <span className="td-skel live-skeleton__chip" />
        <span className="td-skel live-skeleton__title" />
        <span className="td-skel live-skeleton__index" />
        {[0, 1, 2, 3].map((row) => (
          <span className="td-skel live-skeleton__row" key={row} />
        ))}
      </div>
    </main>
  );
}
