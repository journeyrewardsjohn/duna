"use client";

import { Button, Field, Textarea } from "@duna/ui/tideline";
import { useState } from "react";
import { useShell } from "../shell/shell-context";

/**
 * "Describe it": hands the words to Ask Duna, which proposes the place for a
 * person to approve. Nothing is created from here.
 */
export function DescribeToAsk({
  examples,
  noun,
}: {
  readonly examples: readonly string[];
  readonly noun: string;
}) {
  const shell = useShell();
  const [words, setWords] = useState("");
  return (
    <form
      aria-label={`Describe the ${noun}`}
      className="pl-describe"
      onSubmit={(event) => {
        event.preventDefault();
        if (!words.trim()) return;
        shell.openAsk(words.trim());
        setWords("");
      }}
    >
      <Field
        hint={`Ask Duna prepares the ${noun} and you approve it. Nothing is saved until you do.`}
        label="What would you like to create?"
      >
        <Textarea
          maxLength={2000}
          onChange={(event) => setWords(event.currentTarget.value)}
          placeholder={examples[0]}
          rows={3}
          value={words}
        />
      </Field>
      <div className="pl-actions">
        {examples.map((example) => (
          <Button
            className="pl-example"
            key={example}
            onClick={() => setWords(example)}
            size="sm"
            variant="ghost"
          >
            {example}
          </Button>
        ))}
        <Button disabled={!words.trim()} type="submit" variant="secondary">
          Continue with Duna
        </Button>
      </div>
    </form>
  );
}
