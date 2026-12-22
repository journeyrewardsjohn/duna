"use client";

import { TokenInput } from "@duna/ui/tideline";
import { useState } from "react";

export function TokenInputExample() {
  const [ages, setAges] = useState(["U14", "U15"]);
  return (
    <TokenInput
      aria-label="Age groups"
      onValueChange={setAges}
      suggestions={["U13", "U14", "U15", "U16"]}
      value={ages}
    />
  );
}
