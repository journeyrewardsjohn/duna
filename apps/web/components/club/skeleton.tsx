/**
 * The club, offering and coach pages' loading state, shaped like the first
 * screen that is coming (the mark, the light headline, the lead and the
 * action on white, then the photographs), so nothing moves when it arrives.
 * The shimmer rests under reduced motion (the kit's `td-skel`).
 */
export function DetailSkeleton({ label }: { readonly label: string }) {
  return (
    <main
      aria-busy="true"
      className="club-page club-skeleton"
      id="main"
      tabIndex={-1}
    >
      <p className="td-sr" role="status">
        {label}
      </p>
      <div aria-hidden="true" className="site-wrap club-skeleton__hero">
        <span className="td-skel club-skeleton__mark" />
        <span className="td-skel club-skeleton__title" />
        <span className="td-skel club-skeleton__line" />
        <span className="td-skel club-skeleton__line club-skeleton__line--short" />
        <span className="td-skel club-skeleton__button" />
        <span className="club-skeleton__photos">
          <span className="td-skel" />
          <span className="td-skel" />
          <span className="td-skel" />
        </span>
      </div>
    </main>
  );
}
