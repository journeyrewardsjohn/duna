import { FilterBarExample } from "../filter-examples";
import { type GalleryExample, galleryGroups } from "../gallery";

const examples: GalleryExample[] = [
  {
    group: galleryGroups.data,
    order: 5,
    title: "Filter bar",
    wide: true,
    content: <FilterBarExample />,
  },
];

export default examples;
