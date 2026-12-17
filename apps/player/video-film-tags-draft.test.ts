import { describe, expect, it } from "vitest";
import {
  addFilmGuest,
  emptyFilmTags,
  filmSideLimit,
  filmTagsHasSomeone,
  filmTagsInput,
  removeFilmGuest,
  setFilmLabel,
  setFilmPeople,
  suggestedFilmTitle,
} from "./video-film-tags-draft";

const ana = { id: "p-ana", displayName: "Ana Smith" };
const bo = { id: "p-bo", displayName: "Bo Jones" };

describe("tagging who is playing", () => {
  it("starts with nobody and sends nothing", () => {
    expect(filmTagsHasSomeone(emptyFilmTags)).toBe(false);
    expect(filmTagsInput(emptyFilmTags)).toBeUndefined();
  });

  it("sends only the sides that name someone, with trimmed names", () => {
    let draft = setFilmPeople(emptyFilmTags, "A", [ana]);
    draft = addFilmGuest(draft, "A", "  Sam   Guest ");
    draft = setFilmLabel(draft, "A", " Beach House ");
    expect(filmTagsInput(draft)).toEqual({
      sides: [
        {
          side: "A",
          label: "Beach House",
          personIds: ["p-ana"],
          guests: ["Sam Guest"],
        },
      ],
    });
  });

  it("keeps a player on one side only", () => {
    let draft = setFilmPeople(emptyFilmTags, "A", [ana, bo]);
    draft = setFilmPeople(draft, "B", [bo]);
    expect(draft[0].people).toEqual([ana]);
    expect(draft[1].people).toEqual([bo]);
  });

  it("ignores blank and repeated guests and stops at the side limit", () => {
    let draft = addFilmGuest(emptyFilmTags, "B", "  ");
    draft = addFilmGuest(draft, "B", "Lee");
    draft = addFilmGuest(draft, "B", "lee");
    expect(draft[1].guests).toEqual(["Lee"]);
    for (let index = 0; index < filmSideLimit + 2; index += 1) {
      draft = addFilmGuest(draft, "B", `Guest ${index}`);
    }
    expect(draft[1].guests).toHaveLength(filmSideLimit);
    draft = removeFilmGuest(draft, "B", 0);
    expect(draft[1].guests[0]).toBe("Guest 0");
  });

  it("suggests a title from labels or surnames", () => {
    let draft = setFilmPeople(emptyFilmTags, "A", [ana, bo]);
    expect(suggestedFilmTitle(draft)).toBe("Smith / Jones");
    draft = addFilmGuest(draft, "B", "Kai Lee");
    expect(suggestedFilmTitle(draft)).toBe("Smith / Jones vs Lee");
    draft = setFilmLabel(draft, "B", "Utah Juniors");
    expect(suggestedFilmTitle(draft)).toBe("Smith / Jones vs Utah Juniors");
  });
});
