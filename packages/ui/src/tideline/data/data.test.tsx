import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "./data-table";
import { ResourceTimeline } from "./resource-timeline";
import { Meter } from "./stat-tile";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let renderer: ReactTestRenderer | null = null;
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

const people = [
  { id: "1", name: "Mara Lewis", rating: 4.4 },
  { id: "2", name: "Alex Chen", rating: 3.6 },
  { id: "3", name: "Jordan Cruz", rating: 3.9 },
];

describe("DataTable", () => {
  it("sorts from the header and says so with aria-sort", () => {
    act(() => {
      renderer = create(
        <DataTable
          columns={[
            {
              id: "name",
              header: "Name",
              cell: (r) => r.name,
              sortValue: (r) => r.name,
            },
            {
              id: "rating",
              header: "Duna Rating",
              cell: (r) => r.rating.toFixed(1),
              sortValue: (r) => r.rating,
              align: "end",
            },
          ]}
          label="Members"
          rowId={(r) => r.id}
          rows={people}
        />,
      );
    });
    const root = renderer!.root;
    const names = () =>
      root
        .findAllByType("tr")
        .slice(1)
        .map((tr) => tr.findAllByType("td")[0]!.children.join(""));
    expect(names()).toEqual(["Mara Lewis", "Alex Chen", "Jordan Cruz"]);
    const ratingSort = root.findAllByProps({ className: "td-table__sort" })[1]!;
    act(() => ratingSort.props.onClick());
    expect(names()).toEqual(["Alex Chen", "Jordan Cruz", "Mara Lewis"]);
    expect(root.findAllByType("th")[1]!.props["aria-sort"]).toBe("ascending");
  });

  it("shows the bulk bar with the count once rows are selected", () => {
    const onSelectedChange = vi.fn();
    act(() => {
      renderer = create(
        <DataTable
          bulkActions={() => "Message"}
          columns={[{ id: "name", header: "Name", cell: (r) => r.name }]}
          label="Members"
          onSelectedChange={onSelectedChange}
          rowId={(r) => r.id}
          rows={people}
          selectable
          selected={new Set(["1", "3"])}
        />,
      );
    });
    expect(
      renderer!.root
        .findByProps({ className: "td-table__bulk-count" })
        .children.join(""),
    ).toBe("2 selected");
  });

  it("puts the empty state in the body", () => {
    act(() => {
      renderer = create(
        <DataTable
          columns={[{ id: "name", header: "Name", cell: () => "" }]}
          empty="No members match."
          label="Members"
          rowId={() => ""}
          rows={[]}
        />,
      );
    });
    expect(JSON.stringify(renderer!.toJSON())).toContain("No members match.");
  });
});

describe("Meter", () => {
  it("speaks the reading and marks the state", () => {
    act(() => {
      renderer = create(<Meter capacity={12} taken={12} unit="players" />);
    });
    const node = renderer!.root.findByProps({ role: "img" });
    expect(node.props["aria-label"]).toBe("full, 12 of 12 players taken");
    expect(node.props.className).toContain("td-meter--full");
  });
});

describe("ResourceTimeline", () => {
  it("names every block with its time and place and marks what is on now", () => {
    act(() => {
      renderer = create(
        <ResourceTimeline
          blocks={[
            {
              id: "a",
              resourceId: "c1",
              start: 19 * 60,
              end: 20 * 60,
              title: "League",
              kind: "league",
            },
          ]}
          end={23 * 60}
          label="Tonight by court"
          now={19 * 60 + 30}
          onOpen={() => undefined}
          resources={[{ id: "c1", label: "Court 1" }]}
          start={17 * 60}
        />,
      );
    });
    const block = renderer!.root.findByType("button");
    expect(block.props["aria-label"]).toBe(
      "League, Court 1, 7 PM to 8 PM, happening now",
    );
    expect(block.props.className).toContain("td-sf--tide");
  });
});
