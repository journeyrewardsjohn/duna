import { DUNA_LEGAL_ENTITY } from "@duna/core/legal-documents";

/** Who the documents are with and where to write. No phone number is published. */
export function LegalContact() {
  const { address, email, name } = DUNA_LEGAL_ENTITY;
  return (
    <dl className="lc-contact">
      <div>
        <dt>Legal notices, privacy and copyright</dt>
        <dd>
          <a href={`mailto:${email}`}>{email}</a>
        </dd>
      </div>
      <div>
        <dt>Help with an account or booking</dt>
        <dd>
          <a href="mailto:support@duna.coach">support@duna.coach</a>
        </dd>
      </div>
      <div>
        <dt>By mail</dt>
        <dd>
          {name}
          <br />
          {address}
        </dd>
      </div>
    </dl>
  );
}
