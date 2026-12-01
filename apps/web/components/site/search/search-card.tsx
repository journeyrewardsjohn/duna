"use client";

import { buttonClassName, Icon } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type MouseEvent,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { firstViewSettled } from "../first-view";
import {
  DEFAULT_SEARCH,
  discoveryHref,
  type SearchState,
  whatText,
  whenText,
  whereText,
} from "./search-query";
import type { Field } from "./search-pickers";

const loadPickers = () => import("./search-pickers");
const SearchPickers = lazy(() =>
  loadPickers().then((module) => ({ default: module.SearchPickers })),
);

/** Asks the home search to open its phone sheet (cancelable). */
export const OPEN_SEARCH_EVENT = "duna-site-open-search";

const PHONE_QUERY = "(max-width: 759.98px)";

function usePhone() {
  return useSyncExternalStore(
    (notify) => {
      const query = matchMedia(PHONE_QUERY);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

const FIELDS: ReadonlyArray<{ id: Field; label: string }> = [
  { id: "where", label: "Where" },
  { id: "when", label: "When" },
  { id: "what", label: "What" },
];

function Row({
  field,
  value,
  placeholder,
  expanded,
  onOpen,
}: {
  readonly field: (typeof FIELDS)[number];
  readonly value: string;
  readonly placeholder: boolean;
  readonly expanded: boolean;
  readonly onOpen: (field: Field) => void;
}) {
  return (
    <button
      aria-expanded={expanded}
      aria-haspopup="dialog"
      className="site-search__row"
      data-field={field.id}
      onClick={() => onOpen(field.id)}
      type="button"
    >
      <span className="site-search__key">{field.label}</span>
      <span
        className="site-search__value"
        data-placeholder={placeholder || undefined}
      >
        {value}
      </span>
    </button>
  );
}

/**
 * The home page's search, docked on the hero photograph in a glass frame:
 * Where, When and What with their labels, then "Find a game". On desktop each
 * field opens its picker under the dock. On a phone the dock is one line
 * that says the search in words and opens a full-screen sheet with the three
 * stacked; the floating "Find a game" button (`SearchFab`) opens the same
 * sheet. Submitting
 * opens discovery (`/discover`) with the parameters it reads. Without script
 * the form, the phone line and the floating button all land on discovery for
 * this week, anywhere. The pickers live in `SearchPickers`, loaded after the
 * first screen.
 */
export function SearchCard() {
  const router = useRouter();
  const phone = usePhone();
  const [state, setState] = useState<SearchState>(DEFAULT_SEARCH);
  const [open, setOpen] = useState<Field | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const rows = useRef<HTMLDivElement>(null);
  // The pickers' script (place search, calendar, sheet) is fetched after the
  // first screen settles, or when a row is first pressed; the press that
  // opens a row also starts the fetch (first-view settles on pointerdown).
  const [pickersWanted, setPickersWanted] = useState(false);
  useEffect(() => {
    let live = true;
    void firstViewSettled()
      .then(loadPickers)
      .then(() => {
        if (live) setPickersWanted(true);
      });
    return () => {
      live = false;
    };
  }, []);

  const close = () => {
    const was = open;
    setOpen(null);
    if (was) {
      rows.current
        ?.querySelector<HTMLButtonElement>(`[data-field="${was}"]`)
        ?.focus();
    }
  };

  const openField = (field: Field) => {
    setPickersWanted(true);
    if (phone) {
      setSheetOpen(true);
      return;
    }
    setOpen((current) => (current === field ? null : field));
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    setSheetOpen(false);
    setOpen(null);
    router.push(discoveryHref(state));
  };

  const where = whereText(state.where);
  const when = whenText(state.when);
  const what = whatText(state);
  const openSheet = (event: MouseEvent) => {
    event.preventDefault();
    setPickersWanted(true);
    setSheetOpen(true);
  };
  // The page's floating "Find a game" (`SearchFab`, outside the glass dock)
  // asks for the sheet; answering it stops the link's own navigation.
  useEffect(() => {
    const open = (event: Event) => {
      event.preventDefault();
      setPickersWanted(true);
      setSheetOpen(true);
    };
    window.addEventListener(OPEN_SEARCH_EVENT, open);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, open);
  }, []);

  return (
    <div className="site-search" id="search">
      <form
        action="/discover"
        aria-label="Find a game"
        method="get"
        onSubmit={submit}
        role="search"
      >
        <input name="when" type="hidden" value="week" />
        <div className="site-search__rows" ref={rows}>
          {FIELDS.map((field) => (
            <Row
              expanded={phone ? sheetOpen : open === field.id}
              field={field}
              key={field.id}
              onOpen={openField}
              placeholder={
                field.id === "what" &&
                state.what.length === 0 &&
                state.surface === "any"
              }
              value={
                field.id === "where" ? where : field.id === "when" ? when : what
              }
            />
          ))}
        </div>
        <a
          aria-expanded={sheetOpen}
          aria-haspopup="dialog"
          className="site-search__line"
          href="/discover"
          onClick={openSheet}
          role="button"
        >
          <Icon name="search" size="nav" />
          <span className="site-search__line-text">
            <span className="td-sr">Search: </span>
            <b>
              {where}, {when.toLowerCase()}
            </b>
            <span>{what}</span>
          </span>
          <Icon name="chevron-down" size="control" />
        </a>
        <button
          className={buttonClassName({ variant: "primary" }, "site-search__go")}
          type="submit"
        >
          <span className="td-btn__icon td-btn__icon--start">
            <Icon name="search" size="control" />
          </span>
          <span className="td-btn__label">Find a game</span>
        </button>
      </form>
      {pickersWanted ? (
        <Suspense fallback={null}>
          <SearchPickers
            close={close}
            open={open}
            phone={phone}
            setOpen={setOpen}
            setSheetOpen={setSheetOpen}
            setState={setState}
            sheetOpen={sheetOpen}
            state={state}
            submit={submit}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
