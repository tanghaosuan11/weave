import { describe, expect, it } from "vitest";
import {
  allocatePorts,
  portPoint,
  type PortEdge,
  type PortNode,
} from "./ports";

function node(
  id: string,
  x: number,
  y: number,
  width = 100,
  height = 80,
): PortNode {
  return { id, rect: { x, y, width, height } };
}

function edge(id: string, source: string, target: string): PortEdge {
  return { id, source, target };
}

describe("allocatePorts", () => {
  it("puts a single edge at the facing side centers", () => {
    const ports = allocatePorts(
      [node("a", 0, 0), node("b", 300, 0)],
      [edge("e1", "a", "b")],
    );
    const port = ports.get("e1");

    expect(port?.source).toEqual({ side: "right", offset: 0.5 });
    expect(port?.target).toEqual({ side: "left", offset: 0.5 });
    expect(
      portPoint({ x: 0, y: 0, width: 100, height: 80 }, port!.source),
    ).toEqual({ x: 100, y: 40 });
    expect(
      portPoint({ x: 300, y: 0, width: 100, height: 80 }, port!.target),
    ).toEqual({ x: 300, y: 40 });
  });

  it("uses top/bottom ports for vertical relationships", () => {
    const ports = allocatePorts(
      [node("a", 0, 0), node("b", 0, 300)],
      [edge("e1", "a", "b")],
    );

    expect(ports.get("e1")?.source).toEqual({
      side: "bottom",
      offset: 0.5,
    });
    expect(ports.get("e1")?.target).toEqual({ side: "top", offset: 0.5 });
  });

  it("flips sides when the target is to the left", () => {
    const ports = allocatePorts(
      [node("a", 0, 0), node("b", -300, 0)],
      [edge("e1", "a", "b")],
    );

    expect(ports.get("e1")?.source.side).toBe("left");
    expect(ports.get("e1")?.target.side).toBe("right");
  });

  it("distributes a fan-out by target position", () => {
    const nodes = [
      node("a", 0, 200),
      node("b", 300, -100),
      node("c", 300, 100),
      node("d", 300, 300),
      node("e", 300, 500),
    ];
    const ports = allocatePorts(nodes, [
      edge("e-b", "a", "b"),
      edge("e-c", "a", "c"),
      edge("e-d", "a", "d"),
      edge("e-e", "a", "e"),
    ]);

    const offsets = ["e-b", "e-c", "e-d", "e-e"].map(
      (id) => ports.get(id)!.source.offset,
    );
    expect(new Set(offsets).size).toBe(4);
    expect([...offsets].sort((a, b) => a - b)).toEqual(offsets);
    for (const offset of offsets) {
      expect(offset).toBeGreaterThan(0.15);
      expect(offset).toBeLessThan(0.85);
    }
  });

  it("separates reciprocal edges on the shared side", () => {
    const ports = allocatePorts(
      [node("a", 0, 0), node("b", 300, 0)],
      [edge("a-b", "a", "b"), edge("b-a", "b", "a")],
    );

    const sourceA = ports.get("a-b")!.source;
    const targetA = ports.get("b-a")!.target;
    expect(sourceA.side).toBe("right");
    expect(targetA.side).toBe("right");
    expect(sourceA.offset).not.toBe(targetA.offset);
    expect(ports.get("a-b")!.bend).toBe(1);
    expect(ports.get("b-a")!.bend).toBe(-1);
  });

  it("keeps multiple edges between the same pair distinct", () => {
    const ports = allocatePorts(
      [node("a", 0, 0), node("b", 300, 0)],
      [edge("e1", "a", "b"), edge("e2", "a", "b")],
    );

    expect(ports.get("e1")!.source.offset).not.toBe(
      ports.get("e2")!.source.offset,
    );
    expect(ports.get("e1")!.target.offset).not.toBe(
      ports.get("e2")!.target.offset,
    );
    expect(ports.get("e1")!.bend).toBe(1);
    expect(ports.get("e2")!.bend).toBe(-1);
  });

  it("sorts vertically when using top/bottom sides", () => {
    const ports = allocatePorts(
      [node("a", 0, 0), node("b", -300, 300), node("c", 300, 300)],
      [edge("a-b", "a", "b"), edge("a-c", "a", "c")],
      { sides: ["top", "bottom"] },
    );

    expect(ports.get("a-b")!.source.side).toBe("bottom");
    expect(ports.get("a-c")!.source.side).toBe("bottom");
    expect(ports.get("a-b")!.source.offset).toBeLessThan(
      ports.get("a-c")!.source.offset,
    );
  });

  it("keeps existing offsets stable when adding a relation", () => {
    const nodes = [
      node("a", 0, 200),
      node("b", 300, -100),
      node("c", 300, 100),
      node("d", 300, 300),
      node("e", 300, 500),
    ];
    const baseEdges = [
      edge("e-b", "a", "b"),
      edge("e-c", "a", "c"),
      edge("e-d", "a", "d"),
    ];
    const before = allocatePorts(nodes, baseEdges);
    const after = allocatePorts(nodes, [...baseEdges, edge("e-e", "a", "e")], {
      previousPorts: before,
    });

    for (const id of ["e-b", "e-c", "e-d"]) {
      expect(after.get(id)!.source.offset).toBe(before.get(id)!.source.offset);
    }
    expect(after.get("e-e")!.source.offset).not.toBe(
      after.get("e-d")!.source.offset,
    );
  });

  it("keeps remaining offsets stable when removing a relation", () => {
    const nodes = [
      node("a", 0, 200),
      node("b", 300, -100),
      node("c", 300, 100),
      node("d", 300, 300),
    ];
    const all = [
      edge("e-b", "a", "b"),
      edge("e-c", "a", "c"),
      edge("e-d", "a", "d"),
    ];
    const before = allocatePorts(nodes, all);
    const after = allocatePorts(nodes, [all[0]!, all[2]!], {
      previousPorts: before,
    });

    expect(after.get("e-b")!.source.offset).toBe(
      before.get("e-b")!.source.offset,
    );
    expect(after.get("e-d")!.source.offset).toBe(
      before.get("e-d")!.source.offset,
    );
  });

  it("ignores edges whose nodes are missing", () => {
    const ports = allocatePorts([node("a", 0, 0)], [edge("e1", "a", "b")]);
    expect(ports.size).toBe(0);
  });
});

describe("portPoint", () => {
  const rect = { x: 10, y: 20, width: 200, height: 100 };

  it("maps normalized offsets to all four sides", () => {
    expect(portPoint(rect, { side: "left", offset: 0.25 })).toEqual({
      x: 10,
      y: 45,
    });
    expect(portPoint(rect, { side: "right", offset: 0.75 })).toEqual({
      x: 210,
      y: 95,
    });
    expect(portPoint(rect, { side: "top", offset: 0.5 })).toEqual({
      x: 110,
      y: 20,
    });
    expect(portPoint(rect, { side: "bottom", offset: 0.25 })).toEqual({
      x: 60,
      y: 120,
    });
  });
});
