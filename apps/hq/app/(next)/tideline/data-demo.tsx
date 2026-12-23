"use client";

import {
  Avatar,
  AvatarStack,
  Button,
  Chip,
  type DataColumn,
  DataTable,
  Icon,
  ListRow,
  Meter,
  ResourceTimeline,
  RowList,
  RowThumb,
  StatTile,
  type TimelineBlock,
  TaskList,
  TaskRow,
} from "@duna/ui/tideline";
import { useState } from "react";

/* Example data for the gallery. Names and numbers are illustrative. */
const faces = [
  { name: "Maya Rivera" },
  { name: "Alex Chen" },
  { name: "Jordan Cruz" },
  { name: "Mara Lewis" },
];

const h = (hours: number, minutes = 0) => hours * 60 + minutes;

const blocks: TimelineBlock[] = [
  {
    id: "r1",
    resourceId: "c1",
    start: h(17),
    end: h(18, 30),
    title: "Court rental",
    meta: "Jordan C.",
    kind: "rental",
  },
  {
    id: "l1",
    resourceId: "c1",
    start: h(19),
    end: h(20),
    title: "League week 6",
    meta: "2v2 B",
    kind: "league",
  },
  {
    id: "o1",
    resourceId: "c1",
    start: h(20),
    end: h(22, 30),
    title: "Night social",
    meta: "4v4",
    kind: "open",
    people: <AvatarStack max={3} people={faces} size="xs" />,
  },
  {
    id: "j2",
    resourceId: "c2",
    start: h(17, 30),
    end: h(19),
    title: "Junior clinic",
    meta: "8 players",
    kind: "lesson",
  },
  {
    id: "l2",
    resourceId: "c2",
    start: h(19),
    end: h(20),
    title: "League week 6",
    meta: "2v2 AA",
    kind: "league",
  },
  {
    id: "o2",
    resourceId: "c2",
    start: h(20),
    end: h(22, 30),
    title: "Night social",
    meta: "4v4",
    kind: "open",
    people: <AvatarStack max={3} people={faces} size="xs" />,
  },
  {
    id: "p3",
    resourceId: "c3",
    start: h(19),
    end: h(20),
    title: "Private lesson",
    meta: "Coach Mara",
    kind: "lesson",
  },
];

interface Member {
  id: string;
  name: string;
  plan: string;
  rating: number | null;
  lastPlayed: string;
  spent: number;
}

const members: Member[] = [
  {
    id: "1",
    name: "Maya Rivera",
    plan: "Monthly",
    rating: 4.1,
    lastPlayed: "Today",
    spent: 240,
  },
  {
    id: "2",
    name: "Alex Chen",
    plan: "Drop-in",
    rating: 3.6,
    lastPlayed: "Tue",
    spent: 42,
  },
  {
    id: "3",
    name: "Jordan Cruz",
    plan: "Monthly",
    rating: 3.9,
    lastPlayed: "Mon",
    spent: 180,
  },
  {
    id: "4",
    name: "Mara Lewis",
    plan: "Coach",
    rating: 4.4,
    lastPlayed: "Today",
    spent: 0,
  },
  {
    id: "5",
    name: "Theo Park",
    plan: "Drop-in",
    rating: null,
    lastPlayed: "Dec 2",
    spent: 10,
  },
];

const columns: DataColumn<Member>[] = [
  {
    id: "name",
    header: "Name",
    cell: (m) => (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
        <Avatar name={m.name} size="sm" />
        {m.name}
      </span>
    ),
    sortValue: (m) => m.name,
  },
  {
    id: "plan",
    header: "Plan",
    cell: (m) => <Chip kind="taxonomy">{m.plan}</Chip>,
    sortValue: (m) => m.plan,
    hideOnPhone: true,
  },
  {
    id: "rating",
    header: "Duna Rating",
    cell: (m) => (m.rating === null ? "Not rated" : m.rating.toFixed(1)),
    sortValue: (m) => m.rating,
    align: "end",
  },
  {
    id: "last",
    header: "Last played",
    cell: (m) => m.lastPlayed,
    hideOnPhone: true,
  },
  {
    id: "spent",
    header: "Spent",
    cell: (m) => `$${m.spent}`,
    sortValue: (m) => m.spent,
    align: "end",
  },
];

export function DataDemo() {
  const [taken, setTaken] = useState(27);
  const [tasks, setTasks] = useState(["waitlist", "price"]);
  const drop = (id: string) => setTasks((list) => list.filter((t) => t !== id));
  return (
    <div
      style={{
        display: "grid",
        gap: 24,
        gridTemplateColumns: "minmax(0, 1fr)",
      }}
    >
      <div
        style={{
          display: "grid",
          gap: 12,
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
        }}
      >
        <StatTile capacity={30} label="Checked in tonight" value={23} />
        <StatTile
          comparison="last week"
          label="Bookings this week"
          previous={54}
          trend={[30, 34, 41, 38, 44, 52, 61]}
          value={61}
        />
        <StatTile
          comparison="last week"
          format={(v) => `$${v.toLocaleString("en-US")}`}
          label="Paid this week"
          percent
          previous={2210}
          trend={[220, 480, 610, 180, 240, 390, 360]}
          value={2480}
        />
        <StatTile
          comparison="last month"
          downIsGood
          label="No-shows"
          previous={9}
          value={4}
        />
      </div>
      <ResourceTimeline
        blocks={blocks}
        end={h(23)}
        label="Tonight by court"
        now={h(19, 36)}
        onOpen={() => undefined}
        resources={[
          { id: "c1", label: "Court 1", detail: "Sand" },
          { id: "c2", label: "Court 2", detail: "Sand" },
          { id: "c3", label: "Court 3", detail: "Sand · lights" },
        ]}
        start={h(17)}
      />
      <RowList label="Coming up">
        <ListRow
          changeKey={taken}
          href="#night-social"
          leading={
            <RowThumb src="/media/event-library/duna-event-coed-social.webp" />
          }
          meta="Tonight 8 PM · Courts 1 to 4 · $10"
          title="Night social"
          trailing={<Meter capacity={32} taken={taken} />}
          actions={
            <Button
              onClick={() => setTaken((n) => Math.min(32, n + 1))}
              size="sm"
            >
              Add a booking
            </Button>
          }
        />
        <ListRow
          href="#winter-league"
          leading={
            <RowThumb src="/media/event-library/duna-event-night-league.webp" />
          }
          meta="Starts Jan 6 · 2v2 B and AA"
          title="Winter league"
          trailing={<Meter capacity={16} taken={14} unit="teams" />}
        />
        <ListRow
          href="#junior-clinic"
          leading={
            <RowThumb src="/media/event-library/duna-event-junior-clinic.webp" />
          }
          meta="Sat 10 AM · Court 2"
          title="Junior clinic"
          trailing={<Meter capacity={12} taken={12} unit="players" />}
        />
      </RowList>
      <TaskList empty="Nothing needs you right now." label="Needs you">
        {tasks.includes("waitlist") ? (
          <TaskRow
            actions={[
              {
                label: "Let Jordan in",
                run: () => undefined,
                done: "Jordan is in. The payment link is on its way.",
              },
              { label: "Not now", run: () => undefined },
            ]}
            detail="Night social is at 27 of 32. Jordan has waited since Monday."
            leading={<Avatar name="Jordan Cruz" size="md" />}
            onResolved={() => drop("waitlist")}
            title="Jordan Cruz wants the waitlist spot"
          />
        ) : null}
        {tasks.includes("price") ? (
          <TaskRow
            actions={[
              {
                label: "Set the price",
                run: () => undefined,
                done: "Saved: $120 a team.",
              },
            ]}
            detail="Registration opens Monday. Teams cannot pay until a price is set."
            leading={<Icon name="pay" size="control" />}
            onResolved={() => drop("price")}
            title="Winter league has no price yet"
          />
        ) : null}
      </TaskList>
      <DataTable
        bulkActions={() => (
          <Button size="sm" variant="light">
            Message
          </Button>
        )}
        columns={columns}
        defaultSort={{ column: "name", direction: "ascending" }}
        label="Members"
        onOpen={() => undefined}
        rowId={(m) => m.id}
        rows={members}
        selectable
      />
    </div>
  );
}
