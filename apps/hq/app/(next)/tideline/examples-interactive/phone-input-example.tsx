"use client";

import { ContactInput, Field, PhoneInput } from "@duna/ui/tideline";
import { useState } from "react";

export function PhoneInputExample() {
  const [phone, setPhone] = useState("+13105550142");
  const [contact, setContact] = useState("");
  return (
    <>
      <Field label="Phone">
        <PhoneInput onValueChange={setPhone} value={phone} />
      </Field>
      <Field label="Email or phone">
        <ContactInput onValueChange={setContact} value={contact} />
      </Field>
    </>
  );
}
