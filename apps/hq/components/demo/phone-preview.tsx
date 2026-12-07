"use client";

import { report } from "@duna/observability";
import { Icon } from "@duna/ui/icons";
import { Button, EmptyState, IconButton, Select } from "@duna/ui/tideline";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  demoPersonasAction,
  startViewAsAction,
  type DemoPersonaRow,
} from "./demo-view-as-actions";

/** The message duna.coach listens for (packages/api demo-view-as cookie.ts). */
const REFRESH_MESSAGE = "duna-demo:refresh";
const PERSONA_KEY = "duna-demo-preview-person";

interface DemoPreviewApi {
  readonly open: boolean;
  readonly personId?: string;
  /** Opens the preview, as `personId` when given. */
  readonly show: (personId?: string) => void;
  readonly close: () => void;
}

const DemoPreviewContext = createContext<DemoPreviewApi | null>(null);

/** The phone preview's controls, inside a demo club's HQ shell; else null. */
export function useDemoPreview(): DemoPreviewApi | null {
  return useContext(DemoPreviewContext);
}

export function DemoPreviewProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [personId, setPersonId] = useState<string>();
  useEffect(() => {
    setPersonId(window.sessionStorage.getItem(PERSONA_KEY) ?? undefined);
  }, []);
  const show = useCallback((next?: string) => {
    if (next) {
      setPersonId(next);
      window.sessionStorage.setItem(PERSONA_KEY, next);
    }
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const api = useMemo(
    () => ({ open, personId, show, close }),
    [open, personId, show, close],
  );
  return (
    <DemoPreviewContext.Provider value={api}>
      {children}
    </DemoPreviewContext.Provider>
  );
}

function isSameOriginWrite(input: RequestInfo | URL, init?: RequestInit) {
  const method = (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  if (method === "GET" || method === "HEAD") return false;
  const href =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  return new URL(href, window.location.href).origin === window.location.origin;
}

/**
 * After every change HQ makes (a server action or any other same-origin
 * write that succeeds), tell the phone to re-read its page. Posted to the
 * preview's origin only; duna.coach checks it comes from HQ.
 */
function useRefreshAfterWrites(
  frame: React.RefObject<HTMLIFrameElement | null>,
  targetOrigin: string | undefined,
) {
  useEffect(() => {
    if (!targetOrigin) return;
    const original = window.fetch;
    let timer: number | undefined;
    const post = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        frame.current?.contentWindow?.postMessage(
          { type: REFRESH_MESSAGE },
          targetOrigin,
        );
      }, 250);
    };
    const patched: typeof window.fetch = async (input, init) => {
      const response = await original(input, init);
      if (response.ok && isSameOriginWrite(input, init)) post();
      return response;
    };
    window.fetch = patched;
    // Opening (or re-opening) the preview shows the page as it is now.
    post();
    return () => {
      window.clearTimeout(timer);
      if (window.fetch === patched) window.fetch = original;
    };
  }, [frame, targetOrigin]);
}

/**
 * The phone preview docked beside a demo club's HQ pages: duna.coach as one
 * sample person, in a phone frame, switched with the picker above it and
 * refreshed after every change made in HQ.
 */
export function PhonePreviewDock() {
  const preview = useDemoPreview();
  const frame = useRef<HTMLIFrameElement>(null);
  const [personas, setPersonas] = useState<readonly DemoPersonaRow[]>();
  const [view, setView] = useState<{
    readonly personId: string;
    readonly url: string;
    readonly origin: string;
  }>();
  const [problem, setProblem] = useState<string>();
  const open = preview?.open ?? false;
  const chosen = preview?.personId ?? personas?.[0]?.personId;

  useEffect(() => {
    if (!open || personas) return;
    demoPersonasAction()
      .then(setPersonas)
      .catch((error: unknown) => {
        setPersonas([]);
        setProblem("The demo club's people didn't load. Try again.");
        report(error, { event: "hq.demo.personas_failed" });
      });
  }, [open, personas]);

  useEffect(() => {
    if (!open || !chosen || view?.personId === chosen) return;
    let current = true;
    setProblem(undefined);
    void startViewAsAction(chosen).then((started) => {
      if (!current) return;
      if (started.ok) {
        setView({
          personId: chosen,
          url: started.url,
          origin: started.webOrigin,
        });
      } else {
        setProblem(started.message);
      }
    });
    return () => {
      current = false;
    };
  }, [open, chosen, view?.personId]);

  useRefreshAfterWrites(frame, open ? view?.origin : undefined);

  if (!preview) return null;
  const options = (personas ?? []).map((persona) => ({
    value: persona.personId,
    label: `${persona.label} · ${persona.name}`,
  }));
  return (
    <aside
      aria-label="Phone preview"
      className="hqs-preview"
      hidden={!open}
      id="hqs-preview"
    >
      <header className="hqs-preview__head">
        <Select
          aria-label="Preview as"
          className="hqs-preview__persona"
          onValueChange={(value) => value && preview.show(value)}
          options={options}
          value={chosen ?? null}
        />
        {view ? (
          <Button
            onClick={() => {
              if (!chosen) return;
              // A fresh grant: the preview keeps its own.
              void startViewAsAction(chosen).then((started) => {
                if (started.ok) window.open(started.url, "_blank", "noopener");
                else setProblem(started.message);
              });
            }}
            size="sm"
            variant="secondary"
          >
            New tab
          </Button>
        ) : null}
        <IconButton label="Close the phone preview" onClick={preview.close}>
          <Icon name="close" size="control" />
        </IconButton>
      </header>
      <div className="hqs-preview__stage">
        {problem ? (
          <EmptyState
            actions={
              <Button
                onClick={() => {
                  setProblem(undefined);
                  setView(undefined);
                  if (personas?.length === 0) setPersonas(undefined);
                }}
                variant="secondary"
              >
                Try again
              </Button>
            }
            description={problem}
            title="The preview didn't open"
          />
        ) : personas && personas.length === 0 ? (
          <EmptyState
            description="This demo club has no sample people yet."
            title="Nobody to preview"
          />
        ) : (
          <div className="hqs-preview__phone">
            {view ? (
              <iframe
                className="hqs-preview__screen"
                key={view.url}
                ref={frame}
                src={view.url}
                title="duna.coach as a demo member"
              />
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}

/** The top bar's switch for the phone preview (a demo club only). */
export function PhonePreviewToggle() {
  const preview = useDemoPreview();
  if (!preview) return null;
  return (
    <Button
      aria-controls="hqs-preview"
      aria-expanded={preview.open}
      icon={<Icon name="eye" size="control" />}
      onClick={() => (preview.open ? preview.close() : preview.show())}
      size="sm"
      variant="secondary"
    >
      Phone preview
    </Button>
  );
}

/** Marks the shell while the preview is open, for its column. */
export function usePhonePreviewOpen(): boolean {
  return useDemoPreview()?.open ?? false;
}
