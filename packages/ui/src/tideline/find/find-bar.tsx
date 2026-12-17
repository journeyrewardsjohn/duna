"use client";

import {
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { buttonClassName } from "../button/button-style";
import { Sheet, SheetContent } from "../dialog/dialog";

export interface FindBarField {
  id: string;
  /** Small uppercase label: Where, When, What. */
  label: string;
  /** The chosen value as words; empty shows the placeholder. */
  value?: string;
  placeholder: string;
  /** What opens under the field. */
  panel: ReactNode;
  /** The panel's width on wide screens. Default 560. */
  panelWidth?: number;
  /**
   * Makes the field a text input (Where): the typed text, its handler and the
   * combobox props from `useSuggest`.
   */
  input?: {
    value: string;
    onChange: (value: string) => void;
    props?: InputHTMLAttributes<HTMLInputElement>;
  };
}

export interface FindBarProps {
  /** Names the search landmark and the phone sheet. */
  label: string;
  fields: FindBarField[];
  /** The open field's id, or `null`. Controlled so a pick can move on. */
  open: string | null;
  onOpenChange: (id: string | null) => void;
  onSearch: () => void;
  /** Results for what is chosen so far; shown on the search button. */
  count?: number;
  /** "Search · 38 results" on the phone sheet's button. */
  countLabel?: (count: number) => string;
  /** Phone pill title. Default "Find a game". */
  pillTitle?: string;
  className?: string;
}

const PHONE = "(max-width: 760px)";

function usePhone(): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof matchMedia !== "function") return () => {};
      const query = matchMedia(PHONE);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => typeof matchMedia === "function" && matchMedia(PHONE).matches,
    () => false,
  );
}

/**
 * The search bar: labelled fields in one pill, a raised marker that glides to
 * the open field, and one panel that glides between fields (Cross, 320ms)
 * instead of three separate popovers. It opens down, or up when the space
 * below is short. On phones it is one pill that opens a full-height sheet of
 * stacked cards, the open card holding the same panel. Escape and a press
 * outside close it; focus returns to the field.
 */
export function FindBar({
  label,
  fields,
  open,
  onOpenChange,
  onSearch,
  count,
  countLabel = (n) =>
    `Search · ${n.toLocaleString()} ${n === 1 ? "result" : "results"}`,
  pillTitle = "Find a game",
  className,
}: FindBarProps) {
  const phone = usePhone();
  const bar = useRef<HTMLFormElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const up = useRef(false);
  const panelId = useId();
  const current = fields.find((field) => field.id === open) ?? null;

  const place = useCallback(() => {
    const form = bar.current;
    const box = panel.current;
    if (!form || !box || !open) return;
    const cell = form.querySelector<HTMLElement>(`[data-find-field="${open}"]`);
    if (!cell) return;
    const f = cell.getBoundingClientRect();
    const b = form.getBoundingClientRect();
    const field = fields.find((item) => item.id === open);
    const width = Math.min(field?.panelWidth ?? 560, innerWidth - 32);
    const index = fields.findIndex((item) => item.id === open);
    const wanted =
      index === 0
        ? f.left
        : index === fields.length - 1
          ? b.right - width
          : f.left + f.width / 2 - width / 2;
    const left = Math.max(16, Math.min(innerWidth - 16 - width, wanted));
    box.style.left = `${left}px`;
    box.style.width = `${width}px`;
    if (up.current) {
      box.style.top = "auto";
      box.style.bottom = `${innerHeight - b.top + 12}px`;
      box.style.maxHeight = `${b.top - 96}px`;
    } else {
      box.style.bottom = "auto";
      box.style.top = `${b.bottom + 12}px`;
      box.style.maxHeight = `${Math.max(280, innerHeight - b.bottom - 28)}px`;
    }
    if (marker.current) {
      marker.current.style.left = `${f.left - b.left}px`;
      marker.current.style.width = `${f.width}px`;
    }
  }, [open, fields]);

  // Show or hide the panel in the top layer, choosing a side once per opening.
  useLayoutEffect(() => {
    const box = panel.current;
    if (phone || !box) return;
    const showing = box.matches(":popover-open");
    if (open && !showing) {
      const b = bar.current?.getBoundingClientRect();
      if (b) {
        const below = innerHeight - b.bottom - 28;
        up.current = below < 520 && b.top - 96 > below;
      }
      box.dataset.side = up.current ? "up" : "down";
      box.showPopover();
    } else if (!open && showing) {
      box.hidePopover();
    }
    if (open) place();
  }, [open, phone, place]);

  useEffect(() => {
    if (!open || phone) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!bar.current?.contains(target) && !panel.current?.contains(target)) {
        onOpenChange(null);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const id = open;
      onOpenChange(null);
      bar.current
        ?.querySelector<HTMLElement>(
          `[data-find-field="${id}"] input, button[data-find-field="${id}"]`,
        )
        ?.focus();
    };
    addEventListener("scroll", follow, { passive: true });
    addEventListener("resize", follow);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", follow);
      removeEventListener("resize", follow);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, phone, place, onOpenChange]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onOpenChange(null);
    onSearch();
  };

  const summary = fields
    .map((field) => field.value || field.placeholder)
    .join(" · ");

  if (phone) {
    return (
      <div className={cx("td-find td-find--phone", className)}>
        <button
          className="td-find__pill"
          onClick={() => onOpenChange(fields[0]?.id ?? null)}
          type="button"
        >
          <span className="td-find__pilltext">
            <span className="td-find__pilltitle">{pillTitle}</span>
            <span className="td-find__pillsum">{summary}</span>
          </span>
          <span aria-hidden="true" className="td-find__go td-find__go--round">
            <Icon name="search" />
          </span>
        </button>
        <Sheet
          onOpenChange={(next) =>
            onOpenChange(next ? (open ?? fields[0]?.id ?? null) : null)
          }
          open={open !== null}
        >
          <SheetContent className="td-find__sheet" title={label}>
            <div className="td-find__cards">
              {fields.map((field) => (
                <section
                  aria-label={field.label}
                  className="td-find__card"
                  data-open={field.id === open ? "" : undefined}
                  key={field.id}
                >
                  {field.id === open ? (
                    <>
                      <h3 className="td-find__cardtitle">{field.label}?</h3>
                      {field.input ? (
                        <label className="td-find__sheetinput">
                          <Icon name="search" />
                          <input
                            {...field.input.props}
                            aria-label={field.label}
                            onChange={(event) =>
                              field.input?.onChange(event.target.value)
                            }
                            placeholder={field.placeholder}
                            value={field.input.value}
                          />
                        </label>
                      ) : null}
                      {field.panel}
                    </>
                  ) : (
                    <button
                      className="td-find__cardrow"
                      onClick={() => onOpenChange(field.id)}
                      type="button"
                    >
                      <span className="td-find__label">{field.label}</span>
                      <span
                        className="td-find__value"
                        data-empty={field.value ? undefined : ""}
                      >
                        {field.value || field.placeholder}
                      </span>
                    </button>
                  )}
                </section>
              ))}
            </div>
            <div className="td-find__sheetfoot">
              <button
                className={buttonClassName(
                  { variant: "primary", block: true },
                  "td-find__sheetgo",
                )}
                onClick={() => {
                  onOpenChange(null);
                  onSearch();
                }}
                type="button"
              >
                {count === undefined ? "Search" : countLabel(count)}
              </button>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    );
  }

  return (
    <form
      aria-label={label}
      className={cx("td-find", className)}
      data-open={open ? "" : undefined}
      onSubmit={submit}
      ref={bar}
      role="search"
    >
      <span aria-hidden="true" className="td-find__marker" ref={marker} />
      {fields.map((field) =>
        field.input ? (
          <label
            className="td-find__field"
            data-find-field={field.id}
            data-on={field.id === open ? "" : undefined}
            key={field.id}
          >
            <span className="td-find__label">{field.label}</span>
            <input
              {...field.input.props}
              aria-expanded={field.id === open}
              className="td-find__input"
              onChange={(event) => {
                field.input?.onChange(event.target.value);
                if (open !== field.id) onOpenChange(field.id);
              }}
              onFocus={() => open !== field.id && onOpenChange(field.id)}
              placeholder={field.placeholder}
              spellCheck={false}
              value={
                field.input.value ||
                (open === field.id ? "" : (field.value ?? ""))
              }
            />
          </label>
        ) : (
          <button
            aria-controls={panelId}
            aria-expanded={field.id === open}
            className="td-find__field"
            data-find-field={field.id}
            data-on={field.id === open ? "" : undefined}
            key={field.id}
            onClick={() => onOpenChange(field.id === open ? null : field.id)}
            type="button"
          >
            <span className="td-find__label">{field.label}</span>
            <span
              className="td-find__value"
              data-empty={field.value ? undefined : ""}
            >
              {field.value || field.placeholder}
            </span>
          </button>
        ),
      )}
      <button className="td-find__go" type="submit">
        <Icon name="search" />
        <span>Search</span>
        {count !== undefined ? (
          <span className="td-find__count">
            {count.toLocaleString()}
            <span className="td-sr"> results</span>
          </span>
        ) : null}
      </button>
      <div
        aria-label={current?.label}
        className="td-find__panel"
        id={panelId}
        popover="manual"
        ref={panel}
        role="dialog"
      >
        {current ? (
          <div className="td-find__pane" key={current.id}>
            {current.panel}
          </div>
        ) : null}
      </div>
    </form>
  );
}
