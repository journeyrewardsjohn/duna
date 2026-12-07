"use client";

import { report } from "@duna/observability";
import { Icon } from "@duna/ui/icons";
import { Avatar, Button, errorToast } from "@duna/ui/tideline";
import { useState } from "react";
import { startViewAsAction, type DemoPersonaRow } from "./demo-view-as-actions";
import { useDemoPreview } from "./phone-preview";

const firstName = (label: string) => label.trim().split(/\s+/)[0] || label;

/**
 * The demo club's sample people. "Open as" starts a view-as grant and opens
 * duna.coach as that person in a new tab; "Preview" shows them in the phone
 * preview beside HQ.
 */
export function PersonaList({
  personas,
}: {
  readonly personas: readonly DemoPersonaRow[];
}) {
  const preview = useDemoPreview();
  const [opening, setOpening] = useState<string>();
  const open = async (persona: DemoPersonaRow) => {
    setOpening(persona.personId);
    // The tab opens on the click, so no pop-up blocker stands in the way;
    // it goes to the grant's address once the server has started it.
    const tab = window.open("about:blank", "_blank");
    try {
      const started = await startViewAsAction(persona.personId);
      if (started.ok && tab) {
        tab.opener = null;
        tab.location.href = started.url;
      } else {
        tab?.close();
        errorToast(
          started.ok ? "Your browser blocked the new tab." : started.message,
          started.ok ? undefined : { reference: started.reference },
        );
      }
    } catch (error) {
      tab?.close();
      errorToast("Duna couldn't open the demo member. Try again.", {
        reference: report(error, { event: "hq.demo.open_as_failed" }),
      });
    } finally {
      setOpening(undefined);
    }
  };
  return (
    <ul className="hqs-personas">
      {personas.map((persona) => (
        <li className="hqs-personas__row" key={persona.personId}>
          <Avatar decorative name={persona.name} size="sm" />
          <span className="hqs-personas__name">
            {persona.label}
            <span className="td-meta">{persona.name}</span>
          </span>
          <span className="hqs-personas__actions">
            {preview ? (
              <Button
                icon={<Icon name="eye" size="control" />}
                onClick={() => preview.show(persona.personId)}
                size="sm"
                variant="secondary"
              >
                Preview
              </Button>
            ) : null}
            <Button
              loading={opening === persona.personId}
              onClick={() => void open(persona)}
              size="sm"
              variant="primary"
            >
              Open as {firstName(persona.name)}
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
