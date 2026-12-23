/** Adds typed or pasted answers to a list: trimmed, each one once. */
export function addTokens(
  value: readonly string[],
  text: string,
  { max, maxLength }: { readonly max: number; readonly maxLength: number },
): { readonly value: string[]; readonly added: readonly string[] } {
  const seen = new Set(value.map((entry) => entry.toLowerCase()));
  const added: string[] = [];
  for (const part of text.split(/[,;\n]/)) {
    const token = part
      .trim()
      .replaceAll(/\s+/g, " ")
      .slice(0, maxLength)
      .trim();
    const key = token.toLowerCase();
    if (!token || seen.has(key) || value.length + added.length >= max) continue;
    seen.add(key);
    added.push(token);
  }
  return { value: [...value, ...added], added };
}
