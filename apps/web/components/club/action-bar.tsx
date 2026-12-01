/**
 * A page's one action: its words and where it goes. On the club, offering
 * and coach pages it is the in-page dark button on wide screens and the
 * site's floating action (`SiteFab`) on phones; the event page uses the
 * same shape for its own action.
 */
export interface PageAction {
  readonly label: string;
  readonly href: string;
  /** A short line beside the action ("$16.50 all-in"). */
  readonly note?: string;
}
