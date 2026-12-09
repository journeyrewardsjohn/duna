/**
 * A validation failure from the catalog API, said as the part of the offering
 * that needs attention. The API reports these as a JSON list of issues; left
 * alone, a short list reaches the screen as raw JSON and a long one as
 * "Something went wrong on our side".
 */
export function offeringValidationMessage(message: string): string | undefined {
  let issues: unknown;
  try {
    issues = JSON.parse(message);
  } catch {
    return undefined;
  }
  if (!Array.isArray(issues)) return undefined;
  const first = issues[0] as { readonly path?: unknown } | undefined;
  if (!first || !Array.isArray(first.path)) return undefined;
  const [field, at, part] = first.path as readonly unknown[];
  const position = typeof at === "number" ? ` ${at + 1}` : "";
  if (field === "media") {
    if (typeof at !== "number") {
      return "An offering can have up to 24 photos and videos.";
    }
    if (part === "url") {
      return `Photo${position} needs a full web address that starts with https://.`;
    }
    if (part === "variantIndex") {
      return `Photo${position} is set to show for an option this offering doesn't have. Choose "Every option" or another option.`;
    }
    return `Photo${position} has a detail that isn't valid. Remove it and add it again.`;
  }
  if (field === "options") {
    if (part === "name") {
      return `Option${position} needs a name of up to 48 characters.`;
    }
    if (part === "values") {
      return `Option${position} needs at least one choice, each up to 96 characters.`;
    }
    return "An offering can have up to 12 options.";
  }
  return "Some details are missing or not valid. Check the form and try again.";
}
