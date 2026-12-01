import {
  Button,
  Glass,
  GlassCard,
  Icon,
  NoticePill,
  PhotoWash,
  SectionHeadline,
  StatusChip,
  Surface,
  type SurfaceVariant,
} from "@duna/ui/tideline";
import { type GalleryExample, type GalleryGroup } from "../gallery";
import styles from "../gallery.module.css";
import kit from "./kit/kit.module.css";
import { FloatingLayerDemo } from "./kit/tideline5-demos";

const group: GalleryGroup = {
  id: "site",
  title: "Tideline 5: surfaces, glass and the floating layer",
  order: 800,
};

const photo = "/media/event-library/duna-event-golden-hour-pickup.webp";

const surfaces: Array<{ variant: SurfaceVariant; name: string; use: string }> =
  [
    {
      variant: "golden-hour",
      name: "Golden hour",
      use: "Play and community sections",
    },
    {
      variant: "night-court",
      name: "Night court",
      use: "Live and event-day sections",
    },
    { variant: "tide", name: "Tide", use: "Club and coach tool sections" },
    {
      variant: "first-light",
      name: "First light",
      use: "Quiet summaries. Never under glass",
    },
  ];

const examples: GalleryExample[] = [
  {
    group,
    order: 10,
    title: "Surface · the four feature surfaces, with grain",
    wide: true,
    content: (
      <div className={kit.swatches}>
        {surfaces.map((surface) => (
          <Surface
            className={kit.swatch}
            data-swatch-surface={surface.variant}
            key={surface.variant}
            radius="card"
            variant={surface.variant}
          >
            <b className="td-title">{surface.name}</b>
            <span className="td-meta">{surface.use}</span>
          </Surface>
        ))}
      </div>
    ),
  },
  {
    group,
    order: 20,
    title: "Section headline · one per section, alone",
    wide: true,
    content: (
      <Surface as="section" className={kit.surfacePad} variant="tide">
        <SectionHeadline>Run the whole club from one place</SectionHeadline>
        <p className="td-lead">
          Courts, coaches, members and money, in the order the day needs them.
        </p>
        <Button variant="light">See how it works</Button>
      </Surface>
    ),
  },
  {
    group,
    order: 30,
    title: "Glass · pane, frame with card, compact, pill",
    wide: true,
    content: (
      <Surface className={kit.surfacePad} variant="golden-hour">
        <Glass data-glass-example="pane">
          <p className="td-title">Golden hour pickup</p>
          <p className="td-meta">Tonight, 6:30 PM · 4 of 8 spots taken</p>
        </Glass>
        <Glass data-glass-example="frame" variant="frame">
          <GlassCard>
            <p className="td-title">Court 3 is yours</p>
            <p className="td-meta">Sat, Nov 30 · 7:00 PM · 60 min</p>
          </GlassCard>
        </Glass>
        <Glass variant="compact">You&apos;re up in 2 matches</Glass>
        <Glass variant="pill">
          <StatusChip>Coed</StatusChip>
          <StatusChip>AA</StatusChip>
          <StatusChip>A division with a much longer name</StatusChip>
        </Glass>
      </Surface>
    ),
  },
  {
    group,
    order: 40,
    title: "Glass off a surface · the solid fallback (never glass on white)",
    content: (
      <div className={styles.stack}>
        <Glass data-glass-example="fallback">
          <p className="td-title">Not on a surface</p>
          <p className="td-meta">
            A solid slate fill, and a warning in the console during development.
          </p>
        </Glass>
        <Surface className={kit.surfacePad} variant="first-light">
          <p className="td-title">First light takes no glass</p>
          <Glass variant="compact">Solid here too</Glass>
        </Surface>
      </div>
    ),
  },
  {
    group,
    order: 50,
    title: "PhotoWash · foot wash, full wash, no wash",
    wide: true,
    content: (
      <div className={kit.swatches}>
        <PhotoWash
          alt="Players at a beach court at sunset"
          ratio="4 / 5"
          src={photo}
        >
          <StatusChip>Tonight</StatusChip>
          <p className="td-title">Golden hour pickup</p>
          <Glass variant="compact">4 of 8 spots taken</Glass>
        </PhotoWash>
        <PhotoWash
          alt="Players at a beach court at sunset"
          radius="panel"
          ratio="4 / 5"
          src={photo}
          wash="full"
        >
          <p className="td-headline">Find a game near you</p>
          <p className="td-meta">Text can sit anywhere on a full wash.</p>
        </PhotoWash>
        <PhotoWash
          alt="Players at a beach court at sunset"
          ratio="4 / 5"
          src={photo}
          wash="none"
        />
      </div>
    ),
  },
  {
    group,
    order: 60,
    title: "FloatingAction, FloatingBar and NoticePill",
    wide: true,
    content: <FloatingLayerDemo />,
  },
  {
    group,
    order: 70,
    title: "NoticePill · in the page flow",
    content: (
      <div className={styles.row}>
        <NoticePill icon={<Icon name="info" size="inline" />} inline>
          Court changed: 7 to 9
        </NoticePill>
        <NoticePill inline tone="live">
          Live on Court 4
        </NoticePill>
        <NoticePill inline>
          A notice with a much longer sentence than usual, to check that it
          keeps its padding
        </NoticePill>
      </div>
    ),
  },
];

export default examples;
