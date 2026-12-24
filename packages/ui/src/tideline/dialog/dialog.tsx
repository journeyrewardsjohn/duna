"use client";

import {
  Dialog as UiDialog,
  DialogBackdrop as UiDialogBackdrop,
  DialogClose as UiDialogClose,
  DialogContent as UiDialogContent,
  DialogDescription as UiDialogDescription,
  DialogTitle as UiDialogTitle,
  DialogTrigger as UiDialogTrigger,
} from "@ui-sdk/react/dialog";
import {
  Drawer as UiDrawer,
  DrawerBackdrop as UiDrawerBackdrop,
  DrawerClose as UiDrawerClose,
  DrawerContent as UiDrawerContent,
  DrawerDescription as UiDrawerDescription,
  DrawerTitle as UiDrawerTitle,
  DrawerTrigger as UiDrawerTrigger,
} from "@ui-sdk/react/drawer";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  buttonClassName,
  type ButtonStyleOptions,
} from "../button/button-style";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import {
  asksBeforeClosing,
  createDragWatch,
  DRAG_EVENTS,
  holdsUnsavedInput,
  mayDismiss,
} from "./dialog-core";

/** One watch for the page: only one finger or pointer drags a sheet. */
const dragWatch = createDragWatch();

function useDragWatch() {
  useEffect(() => {
    // Added once however many dialogs ask: the browser drops repeats.
    for (const type of DRAG_EVENTS) {
      document.addEventListener(type, dragWatch.see, {
        capture: true,
        passive: true,
      });
    }
  }, []);
}

type Styled<Props> = Omit<Props, "className"> & { className?: string };

/**
 * The rule for input a person has not saved, shared by `Dialog` and `Sheet`:
 * once somebody has typed or chosen something inside, a swipe, an outside
 * press, Escape and the back gesture no longer close it. Escape, an outside
 * press and back ask "Close this?" in the dialog; a swipe (and
 * a phone sheet scrolled out of its host while its height changes) is
 * refused without a question. The dialog's own Close and confirming buttons
 * always work.
 */
interface InputHold {
  /** A field inside changed. */
  readonly mark: () => void;
  /** The "Close this?" question is showing. */
  readonly asking: boolean;
  readonly keep: () => void;
}

const InputHoldContext = createContext<InputHold | null>(null);

const HoldUnsavedInputContext = createContext(false);

/**
 * Turns the unsaved-input rule on for every `Dialog` and `Sheet` below it:
 * each one holds input from the first change to a field inside it, without
 * the screen saying so. An app puts it once at its root (HQ does). Without
 * it a dialog holds input only when it is told to with `holdsInput`.
 */
export function HoldUnsavedInput({ children }: { children: ReactNode }) {
  return (
    <HoldUnsavedInputContext.Provider value>
      {children}
    </HoldUnsavedInputContext.Provider>
  );
}

interface HoldOptions {
  /**
   * Whether the dialog holds input a person would lose. Leave it out and,
   * under `HoldUnsavedInput`, the dialog works it out: it holds input from
   * the first change to a field inside it until it closes. Pass a boolean
   * when the screen knows better (`false` for a dialog whose only field is
   * a filter).
   */
  holdsInput?: boolean;
}

/** The unsaved-input rule for one dialog: what to pass on and when to ask. */
function useInputHold(
  holdsInput: boolean | undefined,
  dismissible = true,
  open: boolean | undefined,
) {
  useDragWatch();
  const [changed, setChanged] = useState(false);
  const [asking, setAsking] = useState(false);
  // A screen that closes its own dialog (after a save) starts the next one clean.
  useEffect(() => {
    if (open !== false) return;
    setChanged(false);
    setAsking(false);
  }, [open]);
  const watching = useContext(HoldUnsavedInputContext);
  const state = { dismissible, holdsInput, changed: watching && changed };
  const held = holdsUnsavedInput(state);
  const mark = useCallback(() => setChanged(true), []);
  const keep = useCallback(() => setAsking(false), []);
  const hold = useMemo<InputHold>(
    () => ({ mark, asking: asking && held, keep }),
    [mark, asking, held, keep],
  );
  return {
    hold,
    dismissible: mayDismiss(state),
    /** A dismissal was refused. */
    refused: (reason: string) => {
      if (asksBeforeClosing(state, reason)) setAsking(true);
    },
    /** The dialog opened or closed. */
    moved: (open: boolean) => {
      if (open) return;
      setChanged(false);
      setAsking(false);
    },
  };
}

/** The question a refused dismissal asks, inside the dialog. */
function DiscardQuestion({ close }: { close: ReactNode }) {
  const hold = useContext(InputHoldContext);
  if (!hold?.asking) return null;
  return (
    <div className="td-dialog__discard" role="alert">
      <p className="td-dialog__discard-words">
        Close this? Anything you entered and did not save is lost.
      </p>
      <div className="td-dialog__discard-actions">
        <button
          className={buttonClassName({ variant: "secondary", size: "sm" })}
          onClick={hold.keep}
          type="button"
        >
          Keep editing
        </button>
        {close}
      </div>
    </div>
  );
}

export type DialogProps = ComponentProps<typeof UiDialog> & HoldOptions;

/**
 * A focused task over the page. UI SDK Dialog: focus moves in and is trapped,
 * Escape and an outside press close it, and focus returns to the trigger. On
 * small touch screens it presents as a sheet (`presentation="auto"`). While
 * it holds input a person has not saved, only its own buttons close it (see
 * `holdsInput`).
 */
export function Dialog({
  presentation = "auto",
  holdsInput,
  dismissible,
  onDismissAttempt,
  onOpenChange,
  ...props
}: DialogProps) {
  const rule = useInputHold(holdsInput, dismissible, props.open);
  return (
    <InputHoldContext.Provider value={rule.hold}>
      <UiDialog
        presentation={presentation}
        {...props}
        dismissible={rule.dismissible}
        onDismissAttempt={(details) => {
          rule.refused(details.reason);
          onDismissAttempt?.(details);
        }}
        onOpenChange={(open, details) => {
          // The sheet's content grew and pushed it out: put it back.
          if (!open && dragWatch.leftByItself(details.reason)) {
            details.cancel();
            return;
          }
          rule.moved(open);
          onOpenChange?.(open, details);
        }}
      />
    </InputHoldContext.Provider>
  );
}

export type DialogTriggerProps = Styled<
  ComponentProps<typeof UiDialogTrigger>
> &
  ButtonStyleOptions;

/** The button that opens the dialog, styled as a Tideline button. */
export function DialogTrigger({
  variant,
  size,
  block,
  className,
  ...props
}: DialogTriggerProps) {
  return (
    <UiDialogTrigger
      className={buttonClassName({ variant, size, block }, className)}
      {...props}
    />
  );
}

export interface DialogContentProps extends Omit<
  ComponentProps<typeof UiDialogContent>,
  "className" | "title" | "children"
> {
  className?: string;
  /** Names the dialog. */
  title: ReactNode;
  /** Context under the title, announced with the dialog. */
  description?: ReactNode;
  children?: ReactNode;
  /** The name of the corner close button. */
  closeLabel?: string;
  /** Leaves the corner close button out, for a dialog that needs an answer. */
  hideClose?: boolean;
}

/** The dialog's surface, with its scrim, title and corner close button. */
export function DialogContent({
  title,
  description,
  children,
  className,
  closeLabel = "Close",
  hideClose = false,
  onInput,
  ...props
}: DialogContentProps) {
  const hold = useContext(InputHoldContext);
  return (
    <>
      <UiDialogBackdrop className="td-scrim" />
      <UiDialogContent
        className={cx("td-dialog", className)}
        {...props}
        onInput={(event) => {
          hold?.mark();
          onInput?.(event);
        }}
      >
        <UiDialogTitle className="td-dialog__title">{title}</UiDialogTitle>
        {description ? (
          <UiDialogDescription className="td-dialog__description">
            {description}
          </UiDialogDescription>
        ) : null}
        {children}
        <DiscardQuestion
          close={
            <UiDialogClose
              className={buttonClassName({ variant: "danger", size: "sm" })}
            >
              Close without saving
            </UiDialogClose>
          }
        />
        {/* Last in the DOM so focus starts on the dialog's first control. */}
        {hideClose ? null : (
          <UiDialogClose
            aria-label={closeLabel}
            className="td-iconbtn td-iconbtn--sm td-dialog__close"
          >
            <Icon name="close" />
          </UiDialogClose>
        )}
      </UiDialogContent>
    </>
  );
}

/** The row of buttons at the end of a dialog or sheet. */
export function DialogActions({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("td-dialog__actions", className)} {...props} />;
}

export type DialogCloseProps = Styled<ComponentProps<typeof UiDialogClose>> &
  ButtonStyleOptions;

/** A button that closes the dialog; its `action` can run first. */
export function DialogClose({
  variant = "ghost",
  size,
  block,
  className,
  ...props
}: DialogCloseProps) {
  return (
    <UiDialogClose
      className={buttonClassName({ variant, size, block }, className)}
      {...props}
    />
  );
}

export type SheetProps = ComponentProps<typeof UiDrawer> & HoldOptions;

/**
 * A panel that slides from an edge: the bottom by default, `side="right"` for
 * a drawer. UI SDK Drawer: swipe to dismiss, focus trap and focus return.
 * While it holds input a person has not saved, only its own buttons close it
 * (see `holdsInput`).
 */
export function Sheet({
  holdsInput,
  dismissible,
  onDismissAttempt,
  onOpenChange,
  ...props
}: SheetProps) {
  const rule = useInputHold(holdsInput, dismissible, props.open);
  return (
    <InputHoldContext.Provider value={rule.hold}>
      <UiDrawer
        {...props}
        dismissible={rule.dismissible}
        onDismissAttempt={(details) => {
          rule.refused(details.reason);
          onDismissAttempt?.(details);
        }}
        onOpenChange={(open, details) => {
          // The sheet's content grew and pushed it out: put it back.
          if (!open && dragWatch.leftByItself(details.reason)) {
            details.cancel();
            return;
          }
          rule.moved(open);
          onOpenChange?.(open, details);
        }}
      />
    </InputHoldContext.Provider>
  );
}

export type SheetTriggerProps = Styled<ComponentProps<typeof UiDrawerTrigger>> &
  ButtonStyleOptions;

export function SheetTrigger({
  variant,
  size,
  block,
  className,
  ...props
}: SheetTriggerProps) {
  return (
    <UiDrawerTrigger
      className={buttonClassName({ variant, size, block }, className)}
      {...props}
    />
  );
}

export interface SheetContentProps extends Omit<
  ComponentProps<typeof UiDrawerContent>,
  "className" | "title" | "children"
> {
  className?: string;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  closeLabel?: string;
  hideClose?: boolean;
}

/** The sheet's surface, with its scrim, grabber, title and close button. */
export function SheetContent({
  title,
  description,
  children,
  className,
  closeLabel = "Close",
  hideClose = false,
  onInput,
  ...props
}: SheetContentProps) {
  const hold = useContext(InputHoldContext);
  return (
    <>
      <UiDrawerBackdrop className="td-scrim" />
      <UiDrawerContent
        className={cx("td-sheet", className)}
        {...props}
        onInput={(event) => {
          hold?.mark();
          onInput?.(event);
        }}
      >
        <span aria-hidden="true" className="td-sheet__grabber" />
        <UiDrawerTitle className="td-dialog__title">{title}</UiDrawerTitle>
        {description ? (
          <UiDrawerDescription className="td-dialog__description">
            {description}
          </UiDrawerDescription>
        ) : null}
        {children}
        <DiscardQuestion
          close={
            <UiDrawerClose
              className={buttonClassName({ variant: "danger", size: "sm" })}
            >
              Close without saving
            </UiDrawerClose>
          }
        />
        {hideClose ? null : (
          <UiDrawerClose
            aria-label={closeLabel}
            className="td-iconbtn td-iconbtn--sm td-dialog__close"
          >
            <Icon name="close" />
          </UiDrawerClose>
        )}
      </UiDrawerContent>
    </>
  );
}

export type SheetCloseProps = Styled<ComponentProps<typeof UiDrawerClose>> &
  ButtonStyleOptions;

export function SheetClose({
  variant = "ghost",
  size,
  block,
  className,
  ...props
}: SheetCloseProps) {
  return (
    <UiDrawerClose
      className={buttonClassName({ variant, size, block }, className)}
      {...props}
    />
  );
}
