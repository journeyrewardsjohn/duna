import { type GalleryExample, galleryGroups } from "../gallery";
import { DataDemo } from "../data-demo";

const examples: GalleryExample[] = [
  {
    group: galleryGroups.data,
    order: 10,
    title: "HQ data: stat tiles, timeline, rows, tasks and table",
    content: <DataDemo />,
  },
];

export default examples;
