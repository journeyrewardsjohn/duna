"use client";

import { Button } from "@duna/ui/tideline";

/** Opens the browser's print window, where a document can be saved as a PDF. */
export function LegalPrint() {
  return (
    <Button
      className="lc-print"
      onClick={() => window.print()}
      variant="secondary"
    >
      Print or save as PDF
    </Button>
  );
}
