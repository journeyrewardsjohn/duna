"use client";

import { type DragEvent, useRef, useState } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { Button } from "../button/button";
import {
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
} from "../dialog/dialog";
import { Field, Input, Textarea } from "../field/field";
import { errorMessage } from "../interactions/errors";
import { MicroRally } from "../loaders/brand-loaders";
import { riseClassName } from "../motion/verbs";
import { Notice } from "../surfaces/surfaces";
import { type RosterSourceView, sourceWords } from "./roster-core";

export const ROSTER_FILE_MAX_BYTES = 3_000_000;

const SHEETS = ".xlsx,.csv,.tsv,.txt";
const DOCUMENTS = ".pdf,.docx,.png,.jpg,.jpeg,.webp,application/pdf,image/*";

interface Reading {
  readonly key: string;
  readonly name: string;
  readonly problem?: string;
}

export interface RosterSourcesProps {
  sources: readonly RosterSourceView[];
  readsDocuments: boolean;
  readsWebsites: boolean;
  /** The club's website, offered as a source. */
  website?: string;
  /** Reads one source into the draft; rejects with words when it can't. */
  onFile: (file: File) => Promise<void>;
  onText: (text: string) => Promise<void>;
  onWebsite: (url: string, allowReading: boolean) => Promise<void>;
  /** Nothing has been found yet: the drop zone leads. */
  first: boolean;
}

/**
 * Where rosters come from: any number of files dropped at once, pasted text,
 * or the club's own website. Each is read on its own, so one that fails
 * never holds up the others.
 */
export function RosterSources({
  sources,
  readsDocuments,
  readsWebsites,
  website,
  onFile,
  onText,
  onWebsite,
  first,
}: RosterSourcesProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState<readonly Reading[]>([]);
  const [asking, setAsking] = useState<"text" | "website">();
  const queue = useRef<Promise<void>>(Promise.resolve());

  const read = (name: string, work: () => Promise<void>) => {
    const key = `${name}-${Date.now()}-${Math.random()}`;
    setReading((current) => [...current, { key, name }]);
    // One after another: each is added to what the last one found.
    queue.current = queue.current.then(async () => {
      try {
        await work();
        setReading((current) => current.filter((item) => item.key !== key));
      } catch (error) {
        const problem = errorMessage(
          error,
          "Duna couldn't read this. Try it again.",
        );
        setReading((current) =>
          current.map((item) =>
            item.key === key ? { ...item, problem } : item,
          ),
        );
      }
    });
    return queue.current;
  };

  const take = (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      if (file.size > ROSTER_FILE_MAX_BYTES) {
        setReading((current) => [
          ...current,
          {
            key: `${file.name}-${Date.now()}`,
            name: file.name,
            problem:
              "This file is over 3 MB. Send a smaller one, or paste the names.",
          },
        ]);
      } else void read(file.name, () => onFile(file));
    }
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer.files);
  };

  const blocked = sources.filter(
    (source) =>
      source.needsPermission &&
      !sources.some(
        (other) => other.name === source.name && !other.needsPermission,
      ),
  );
  const lastBlocked = blocked.at(-1);

  return (
    <div className="td-rostersrc">
      <div
        className={cx(
          "td-rosterdrop",
          !first && "td-rosterdrop--compact",
          over && "td-rosterdrop--over",
        )}
        onDragLeave={() => setOver(false)}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDrop={drop}
      >
        <div className="td-rosterdrop__text">
          <p className="td-rosterdrop__title">
            {first ? "Drop your rosters here" : "Add another roster"}
          </p>
          <p className="td-rosterdrop__hint">
            {readsDocuments
              ? "Spreadsheets, PDFs or photos, one file or several. Any layout works."
              : "Excel or CSV, one file or several. Any layout works."}
          </p>
        </div>
        <div className="td-rosterdrop__actions">
          <Button
            icon={<Icon name="upload" />}
            onClick={() => input.current?.click()}
            size={first ? "md" : "sm"}
            variant={first ? "primary" : "secondary"}
          >
            Choose files
          </Button>
          <Button
            onClick={() => setAsking("text")}
            size={first ? "md" : "sm"}
            variant="secondary"
          >
            Paste names
          </Button>
          {readsWebsites ? (
            <Button
              onClick={() => setAsking("website")}
              size={first ? "md" : "sm"}
              variant="secondary"
            >
              Use our website
            </Button>
          ) : null}
        </div>
        <input
          accept={readsDocuments ? `${SHEETS},${DOCUMENTS}` : SHEETS}
          aria-label="Roster files"
          className="td-sr"
          multiple
          onChange={(event) => {
            take(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
          ref={input}
          tabIndex={-1}
          type="file"
        />
      </div>

      {sources.length || reading.length ? (
        <ul aria-label="What was read" className="td-rostersrc__list">
          {sources
            .filter((source) => !source.needsPermission)
            .map((source) => (
              <li
                className={riseClassName({}, "td-rostersrc__item")}
                key={source.id}
              >
                <Icon
                  name={
                    source.outcome === "read"
                      ? "check"
                      : source.outcome === "partly-read"
                        ? "info"
                        : "alert"
                  }
                  size="inline"
                />
                <span>
                  <strong>{source.name}</strong> {sourceWords(source)}
                </span>
              </li>
            ))}
          {reading.map((item) => (
            <li
              aria-busy={!item.problem}
              className="td-rostersrc__item"
              key={item.key}
              role="status"
            >
              {item.problem ? (
                <Icon name="alert" size="inline" />
              ) : (
                <span className="td-rostersrc__busy">
                  <MicroRally />
                </span>
              )}
              <span>
                <strong>{item.name}</strong>{" "}
                {item.problem ?? "Finding teams and players…"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {lastBlocked ? (
        <Notice
          action={
            <Button
              onClick={() =>
                void read(lastBlocked.name, () =>
                  onWebsite(lastBlocked.name, true),
                )
              }
              size="sm"
              variant="secondary"
            >
              Allow Duna to read it
            </Button>
          }
          role="status"
          title="Your website asks automated tools not to read it"
          tone="info"
        >
          It’s your club’s site, so you can allow Duna to read it this once.
        </Notice>
      ) : null}

      <Dialog
        holdsInput
        onOpenChange={(open) => {
          if (!open) setAsking(undefined);
        }}
        open={asking !== undefined}
      >
        {asking ? (
          <SourceForm
            key={asking}
            kind={asking}
            onRead={(value) => {
              setAsking(undefined);
              void (asking === "text"
                ? read("Pasted names", () => onText(value))
                : read(value, () => onWebsite(value, false)));
            }}
            website={website}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function SourceForm({
  kind,
  website,
  onRead,
}: {
  kind: "text" | "website";
  website?: string;
  onRead: (value: string) => void;
}) {
  const [value, setValue] = useState(kind === "website" ? (website ?? "") : "");
  const [tried, setTried] = useState(false);
  const enough = value.trim().length > 3;
  const text = kind === "text";
  return (
    <DialogContent
      description={
        text
          ? "Copy the rows from a spreadsheet, an email or a document."
          : "Duna looks for team and roster pages. You check everything it finds."
      }
      title={text ? "Paste names" : "Find teams on your website"}
    >
      <form
        className="td-rosterform"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (enough) onRead(value.trim());
        }}
      >
        {text ? (
          <Field
            error={tried && !enough ? "Paste at least one name." : undefined}
            label="Teams and players"
          >
            <Textarea
              onChange={(event) => setValue(event.currentTarget.value)}
              placeholder={"16 Gold\n3  Jordan Lee  Setter  2029"}
              required
              rows={9}
              spellCheck={false}
              value={value}
            />
          </Field>
        ) : (
          <Field
            error={
              tried && !enough ? "Enter your website's address." : undefined
            }
            label="Website"
          >
            <Input
              autoComplete="url"
              inputMode="url"
              onChange={(event) => setValue(event.currentTarget.value)}
              placeholder="yourclub.com/teams"
              required
              value={value}
            />
          </Field>
        )}
        <DialogActions>
          <DialogClose>Cancel</DialogClose>
          <Button type="submit" variant="primary">
            {text ? "Read names" : "Look for teams"}
          </Button>
        </DialogActions>
      </form>
    </DialogContent>
  );
}
