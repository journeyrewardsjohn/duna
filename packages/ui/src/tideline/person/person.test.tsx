import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import {
  PersonChecklist,
  PersonCombobox,
  PersonLine,
  PersonSelect,
  type PersonOption,
} from "./index";
import { Checkbox } from "../toggles";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function render(element: React.ReactElement): ReactTestRenderer {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(element);
  });
  return renderer!;
}

function text(renderer: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === "string") out.push(node);
    else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === "object" && "children" in node)
      walk((node as { children: unknown }).children);
  };
  walk(renderer.toJSON());
  return out.join(" ");
}

const people: PersonOption[] = [
  { value: "mara", name: "Mara Okafor", avatarUrl: "https://x.test/mara.jpg" },
  { value: "theo", name: "Theo Lind", detail: "Assistant" },
  { value: "ines", name: "Ines Vega", disabled: true },
];

describe("PersonLine", () => {
  it("hides the avatar from screen readers and says the name once", () => {
    const renderer = render(
      <PersonLine detail="Lead coach" name="Mara Okafor" />,
    );
    const hidden = renderer.root.findAll(
      (node) => node.props["aria-hidden"] === true,
    );
    expect(hidden.length).toBeGreaterThan(0);
    const out = text(renderer);
    expect(out.match(/Mara Okafor/g)).toHaveLength(1);
    expect(out).toContain("MO");
    expect(out).toContain("Lead coach");
  });

  it("shows initials when there is no photo", () => {
    expect(text(render(<PersonLine name="Theo Lind" />))).toContain("TL");
  });
});

describe("PersonChecklist", () => {
  it("names each checkbox by the person and stacks the chosen faces", () => {
    const renderer = render(
      <PersonChecklist
        legend="Coaches"
        onValueChange={() => {}}
        people={people}
        value={["mara", "theo"]}
      />,
    );
    const stack = renderer.root.find((node) => node.props.role === "img");
    expect(stack.props["aria-label"]).toBe("Coaches: Mara Okafor, Theo Lind");
    expect(text(renderer)).toContain("Ines Vega");
  });

  it("adds and removes ids, and leaves out the stack when nobody is chosen", () => {
    const onValueChange = vi.fn();
    const renderer = render(
      <PersonChecklist
        legend="Coaches"
        onValueChange={onValueChange}
        people={people}
        value={["mara"]}
      />,
    );
    const boxes = renderer.root.findAllByType(Checkbox);
    act(() => boxes[1]!.props.onCheckedChange(true, {}));
    expect(onValueChange).toHaveBeenLastCalledWith(["mara", "theo"]);
    act(() => boxes[0]!.props.onCheckedChange(false, {}));
    expect(onValueChange).toHaveBeenLastCalledWith([]);

    const empty = render(
      <PersonChecklist
        legend="Coaches"
        onValueChange={() => {}}
        people={people}
        value={[]}
      />,
    );
    expect(
      empty.root.findAll((node) => node.props.role === "img"),
    ).toHaveLength(0);
  });

  it("disables a person who cannot be chosen", () => {
    const renderer = render(
      <PersonChecklist
        legend="Coaches"
        onValueChange={() => {}}
        people={people}
        value={[]}
      />,
    );
    const boxes = renderer.root.findAllByType(Checkbox);
    expect(boxes.map((box) => Boolean(box.props.disabled))).toEqual([
      false,
      false,
      true,
    ]);
  });
});

describe("PersonSelect", () => {
  it("shows the chosen person's avatar and name in the trigger", () => {
    const renderer = render(
      <PersonSelect
        aria-label="Coach"
        onValueChange={() => {}}
        people={people}
        value="theo"
      />,
    );
    const out = text(renderer);
    expect(out).toContain("Theo Lind");
    expect(out).toContain("TL");
  });

  it("shows a plain leading choice without an avatar", () => {
    const renderer = render(
      <PersonSelect
        aria-label="Coach"
        leading={[{ value: "all", label: "All coaches" }]}
        onValueChange={() => {}}
        people={people}
        value="all"
      />,
    );
    expect(text(renderer)).toContain("All coaches");
  });

  it("shows the placeholder while nobody is chosen", () => {
    const renderer = render(
      <PersonSelect
        aria-label="Coach"
        onValueChange={() => {}}
        people={people}
        placeholder="Pick a coach"
        value={null}
      />,
    );
    expect(text(renderer)).toContain("Pick a coach");
  });
});

describe("PersonCombobox", () => {
  it("puts the chosen person's avatar beside the input", () => {
    const renderer = render(
      <PersonCombobox
        aria-label="Booked for"
        onValueChange={() => {}}
        people={people}
        value="mara"
      />,
    );
    expect(text(renderer)).toContain("MO");
    const none = render(
      <PersonCombobox
        aria-label="Booked for"
        onValueChange={() => {}}
        people={people}
        value={null}
      />,
    );
    expect(text(none)).not.toContain("MO");
  });
});
