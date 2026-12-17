import { FindDemo } from "../find-demo";
import { type GalleryExample, galleryGroups } from "../gallery";

const examples: GalleryExample[] = [
  {
    group: galleryGroups.interactions,
    order: 20,
    title:
      "FindBar: Where (SuggestList), When (RangeCalendar), What (ChoiceTiles)",
    wide: true,
    content: <FindDemo />,
  },
];

export default examples;
