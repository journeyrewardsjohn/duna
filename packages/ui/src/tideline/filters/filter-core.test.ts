import { describe, expect, it, vi } from "vitest";
import {
  activeFilters,
  clearFilters,
  countFilters,
  type Filter,
} from "./filter-core";

function bar() {
  const calls = {
    position: vi.fn(),
    grad: vi.fn(),
    film: vi.fn(),
    sort: vi.fn(),
  };
  const filters: Filter[] = [
    {
      kind: "select",
      id: "position",
      label: "Position",
      options: [{ value: "s", label: "Setter" }],
      value: "s",
      onValueChange: calls.position,
    },
    {
      kind: "multi",
      id: "grad",
      label: "Class",
      options: ["2027", "2028"],
      value: ["2028", "2031"],
      onValueChange: calls.grad,
    },
    {
      kind: "toggle",
      id: "film",
      label: "Has film",
      value: true,
      onValueChange: calls.film,
    },
    {
      kind: "select",
      id: "sort",
      label: "Sort",
      options: ["Name"],
      value: "Name",
      always: true,
      onValueChange: calls.sort,
    },
  ];
  return { filters, calls };
}

describe("filters", () => {
  it("lists picked values by label, and keeps a value its options lost", () => {
    expect(
      activeFilters(bar().filters).map(({ label, value }) => [label, value]),
    ).toEqual([
      ["Position", "Setter"],
      ["Class", "2028"],
      ["Class", "2031"],
    ]);
  });

  it("counts toggles but never a sort order", () => {
    expect(countFilters(bar().filters)).toBe(4);
  });

  it("removes one value and leaves the others", () => {
    const { filters, calls } = bar();
    activeFilters(filters)[1]!.remove();
    expect(calls.grad).toHaveBeenCalledWith(["2031"]);
    expect(calls.position).not.toHaveBeenCalled();
  });

  it("clears every filter and leaves the sort order alone", () => {
    const { filters, calls } = bar();
    clearFilters(filters);
    expect(calls.position).toHaveBeenCalledWith(null);
    expect(calls.grad).toHaveBeenCalledWith([]);
    expect(calls.film).toHaveBeenCalledWith(false);
    expect(calls.sort).not.toHaveBeenCalled();
  });
});
