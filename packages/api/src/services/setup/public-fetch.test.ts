import { afterEach, expect, it, vi } from "vitest";

const lookups = vi.hoisted(() => ({
  answer: [] as { address: string; family: number }[],
}));
vi.mock("node:dns", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  lookup: (
    _host: string,
    _options: object,
    done: (error: null, found: object[]) => void,
  ) => done(null, lookups.answer),
}));

import { fetchPublic } from "./public-fetch";

afterEach(() => {
  lookups.answer = [];
});
const options = { accept: "*/*", maxBytes: 1_000, timeoutMs: 2_000 };

it.each([
  "https://127.0.0.1/",
  "https://localhost/",
  "https://user:secret@example.com/",
  "ftp://example.com/",
  "https://example.com:8443/",
])("never opens %s", async (address) => {
  expect(await fetchPublic(address, options)).toEqual({
    ok: false,
    reason: "address-not-allowed",
  });
});

it.each(["10.0.0.4", "169.254.169.254", "::ffff:127.0.0.1"])(
  "refuses a public name that resolves to %s as it connects",
  async (address) => {
    lookups.answer = [
      { address: "151.101.1.1", family: 4 },
      { address, family: address.includes(":") ? 6 : 4 },
    ];
    expect(await fetchPublic("https://club.example.com/", options)).toEqual({
      ok: false,
      reason: "address-not-allowed",
    });
  },
);
