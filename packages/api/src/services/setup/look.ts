/**
 * The club's look on its home page: gathers the pictures that could be its
 * logo or its photo, draws a small copy of each, and has them looked at
 * (./assistants.ts). What comes back is an id or a colour from these lists,
 * so nothing is proposed that the club's own page does not show.
 */
import { normaliseSetupUrl } from "./url-safety";
import type { LookPicker, PictureChoice } from "./assistants";
import type { SitePicture } from "./html";
import { setupLimits } from "./limits";
import type { SetupReaderBranding, SetupReaderPage } from "./reader";

export interface SmallCopy {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  /** The colours a logo is drawn in, the largest area first. */
  readonly colors: readonly string[];
}
/** A small copy of one picture, or nothing when it can't be used. */
export type DrawSmallCopy = (
  url: string,
  as: "logo" | "photo",
) => Promise<SmallCopy | undefined>;

const publicAddress = (value: string | null | undefined) => {
  const checked = value ? normaliseSetupUrl(value) : undefined;
  return checked?.ok && checked.url.startsWith("https://")
    ? checked.url
    : undefined;
};

export async function chooseLook(input: {
  readonly page: SetupReaderPage;
  readonly clubName: string;
  readonly draw: DrawSmallCopy;
  readonly pick: LookPicker;
}): Promise<SetupReaderBranding | undefined> {
  const { branding, media } = input.page;
  if (!media) return branding;
  const wanted = (
    first: readonly (string | null | undefined)[],
    kinds: readonly SitePicture["as"][],
    limit: number,
  ) => {
    const notes = new Map<string, string>();
    for (const value of first) {
      const url = publicAddress(value);
      if (url) notes.set(url, "the site's own choice");
    }
    for (const kind of kinds)
      for (const picture of media.pictures) {
        const url = picture.as === kind && publicAddress(picture.url);
        if (url && !notes.has(url))
          notes.set(url, [kind, picture.alt].filter(Boolean).join(": "));
      }
    return [...notes].slice(0, limit);
  };
  let failure: { readonly error: unknown } | undefined;
  // Twice as many as are shown: some turn out too small or unreadable.
  const drawAll = async (
    found: readonly (readonly [string, string])[],
    as: "logo" | "photo",
    limit: number,
  ) =>
    (
      await Promise.all(
        found.map(async ([url, note]) => {
          const copy = await input.draw(url, as).catch((error: unknown) => {
            // An unusable picture is `undefined`. This is Duna's own fault.
            failure ??= { error };
            return undefined;
          });
          return copy ? [{ url, note, copy }] : [];
        }),
      )
    )
      .flat()
      .slice(0, limit);
  const [logos, photos] = await Promise.all([
    drawAll(
      wanted(
        [branding?.logo],
        ["logo", "icon"],
        setupLimits.maxLogoChoices * 2,
      ),
      "logo",
      setupLimits.maxLogoChoices,
    ),
    drawAll(
      wanted([], ["photo", "share"], setupLimits.maxPhotoChoices * 2),
      "photo",
      setupLimits.maxPhotoChoices,
    ),
  ]);
  // Nothing drawn because the drawing is broken: say so instead of choosing
  // blind. The caller logs it and goes on with what the site itself names.
  if (failure && logos.length === 0 && photos.length === 0) throw failure.error;
  const video = media.videos.map(publicAddress).find(Boolean);
  if (logos.length === 0 && photos.length === 0) return { ...branding, video };

  const colors = [
    ...new Set(
      [
        ...logos.flatMap(({ copy }) => copy.colors.slice(0, 3)),
        ...Object.values(branding?.colors ?? {}),
        ...media.colors,
      ].flatMap((color) => color?.toUpperCase() ?? []),
    ),
  ].slice(0, 24);
  const shown = (
    list: typeof logos,
    offset: number,
  ): readonly PictureChoice[] =>
    list.map(({ note, copy }, index) => ({
      id: offset + index,
      note: `${note} (${copy.width}×${copy.height})`.slice(0, 200),
      dataUrl: copy.dataUrl,
    }));
  const choice = await input.pick({
    clubName: input.clubName,
    logos: shown(logos, 1),
    photos: shown(photos, 101),
    colors,
  });
  const listed = (color: string | null) =>
    color && colors.includes(color.toUpperCase())
      ? color.toUpperCase()
      : undefined;
  const primary = listed(choice.primary);
  const accent = listed(choice.accent);
  return {
    logo: choice.logo === null ? undefined : logos[choice.logo - 1]?.url,
    icon: publicAddress(branding?.icon),
    photo: choice.photo === null ? undefined : photos[choice.photo - 101]?.url,
    video,
    colors: primary
      ? { primary, ...(accent && accent !== primary ? { accent } : {}) }
      : branding?.colors,
    lookedAt: true,
  };
}
