import {
  BarChart,
  ChartSkeleton,
  type ChartSeries,
  Sparkline,
  StatTile,
  TrendChart,
} from "@duna/ui/tideline";
import { type GalleryExample, type GalleryGroup } from "../gallery";
import styles from "../gallery.module.css";

const group: GalleryGroup = {
  id: "charts",
  title: "Charts and figures",
  order: 530,
};

/** Sample figures for the gallery only; no screen shows these. */
const weeks = ["Oct 6", "Oct 13", "Oct 20", "Oct 27", "Nov 3", "Nov 10"];
const booked: ChartSeries = {
  id: "booked",
  label: "Places booked",
  data: [38, 44, 41, 52, 49, 61].map((value, index) => ({
    key: weeks[index]!,
    label: weeks[index]!,
    value,
  })),
};
const collected: ChartSeries = {
  id: "collected",
  label: "Collected",
  tone: "hardwood",
  data: [184_000, 212_500, 198_000, 246_000, null, 271_500].map(
    (value, index) => ({ key: weeks[index]!, label: weeks[index]!, value }),
  ),
};
const fill: ChartSeries = {
  id: "fill",
  label: "Places filled",
  data: [
    {
      key: "a",
      label: "Tuesday beginners clinic",
      value: 92,
      detail: "4 sessions · 44 of 48 places",
    },
    {
      key: "b",
      label: "Junior academy",
      value: 78,
      detail: "6 sessions · 56 of 72 places",
    },
    {
      key: "c",
      label: "Open play",
      value: 61,
      detail: "8 sessions · 78 of 128 places",
    },
    {
      key: "d",
      label: "Advanced drills",
      value: 35,
      detail: "2 sessions · 7 of 20 places",
    },
  ],
};
const planned: ChartSeries = {
  id: "planned",
  label: "Planned",
  data: [60, 65, 70, 40, 75, 55].map((value, index) => ({
    key: weeks[index]!,
    label: weeks[index]!,
    value,
  })),
};
const delivered: ChartSeries = {
  id: "delivered",
  label: "Delivered",
  tone: "hardwood",
  data: [55, 66, null, 42, 70, 50].map((value, index) => ({
    key: weeks[index]!,
    label: weeks[index]!,
    value,
  })),
};
const courts: ChartSeries = {
  id: "courts",
  label: "Court hire",
  tone: "dune",
  data: [12, 14, 9, 18, 16, 20].map((value, index) => ({
    key: weeks[index]!,
    label: weeks[index]!,
    value,
  })),
};
const money = { kind: "money", currency: "USD" } as const;

const examples: GalleryExample[] = [
  {
    group,
    order: 10,
    title: "StatTile with a Sparkline",
    wide: true,
    content: (
      <div className={styles.tiles}>
        <StatTile
          href="#charts"
          label="Places booked"
          note="18% more than October"
          trend={{ series: booked }}
          value="285"
        />
        <StatTile
          label="Collected"
          note="Paid orders, before refunds"
          trend={{ series: collected, format: money }}
          value="$11,120"
        />
        <StatTile label="Places filled" note="185 of 268 places" value="69%" />
      </div>
    ),
  },
  {
    group,
    order: 20,
    title: "BarChart (columns over time)",
    content: (
      <BarChart
        categoryHeader="Week starting"
        label="Places booked each week"
        series={[booked]}
      />
    ),
  },
  {
    group,
    order: 30,
    title: "BarChart horizontal (a ranking, 0 to 100%)",
    content: (
      <BarChart
        categoryHeader="Session"
        format={{ kind: "percent" }}
        label="How full each kind of session was"
        max={100}
        orientation="horizontal"
        series={[fill]}
      />
    ),
  },
  {
    group,
    order: 40,
    title: "BarChart grouped (a gap is not recorded)",
    content: (
      <BarChart
        categoryHeader="Week"
        label="Planned and delivered load by week"
        max={100}
        series={[planned, delivered]}
      />
    ),
  },
  {
    group,
    order: 50,
    title: "BarChart stacked",
    content: (
      <BarChart
        categoryHeader="Week starting"
        label="Bookings by kind each week"
        layout="stacked"
        series={[booked, courts]}
      />
    ),
  },
  {
    group,
    order: 60,
    title: "TrendChart (area, money)",
    content: (
      <TrendChart
        categoryHeader="Week starting"
        format={money}
        label="Collected each week"
        series={[collected]}
      />
    ),
  },
  {
    group,
    order: 70,
    title: "TrendChart (lines)",
    content: (
      <TrendChart
        categoryHeader="Week"
        label="Planned and delivered load"
        max={100}
        series={[planned, delivered]}
      />
    ),
  },
  {
    group,
    order: 80,
    title: "Sparkline on its own",
    content: <Sparkline height={48} series={booked} />,
  },
  {
    group,
    order: 90,
    title: "Empty and loading",
    content: (
      <>
        <BarChart
          empty="No sessions ran this week."
          label="Places booked each week"
          series={[{ id: "none", label: "Places booked", data: [] }]}
        />
        <ChartSkeleton label="Loading the chart" />
        <ChartSkeleton height={160} kind="line" />
        <ChartSkeleton kind="stat" />
      </>
    ),
  },
];

export default examples;
