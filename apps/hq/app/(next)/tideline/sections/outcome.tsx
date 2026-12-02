import { type GalleryExample, type GalleryGroup } from "../gallery";
import { OutcomeKindsDemo, OutcomeSizesDemo } from "./kit/outcome-demos";

/** OutcomeMoment: the mark building to tell how something ended. */
const group: GalleryGroup = { id: "outcome", title: "Outcome", order: 160 };

const examples: GalleryExample[] = [
  {
    group,
    order: 10,
    title: "OutcomeMoment · kind: rally, cross, step-back, fall-back",
    wide: true,
    content: <OutcomeKindsDemo />,
  },
  {
    group,
    order: 20,
    title: "OutcomeMoment · size: sm, md, lg",
    content: <OutcomeSizesDemo />,
  },
];

export default examples;
