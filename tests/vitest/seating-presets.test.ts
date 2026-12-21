import { describe, expect, it } from "vitest";
import {
  createRectTable,
  createRectTableEntity,
  createRoundTable,
  createRoundTableEntity,
  createRowBlock,
  createStage,
  createStageEntity,
  createStandingZone,
  createStandingZoneEntity,
} from "../../packages/venue-seating/src/presets";

describe("venue-seating block presets", () => {
  it("creates linear, arc, and fan row block presets with expected defaults", () => {
    const linear = createRowBlock({ name: "A", rows: 5, cols: 10 });
    expect(linear.block.kind).toBe("rows");
    expect(linear.block.layout).toBe("linear");
    expect(linear.block.curve).toBe(0);
    expect(linear.block.fanAngle).toBeUndefined();
    expect(linear.spatial.occupiesSpace).toBe(true);

    const arc = createRowBlock({
      name: "Arc",
      rows: 4,
      cols: 8,
      layout: "arc",
      x: 10,
      y: 20,
      band: "vip",
      rotation: 15,
      gap: 20,
      step: 25,
    });
    expect(arc.block.curve).toBe(24);
    expect(arc.block.band).toBe("vip");
    expect(arc.block.rotation).toBe(15);

    const fan = createRowBlock({
      name: "Fan",
      rows: 3,
      cols: 6,
      layout: "fan",
      fanAngle: 120,
      curve: 12,
      spatial: { occupiesSpace: false },
    });
    expect(fan.block.fanAngle).toBe(120);
    expect(fan.block.curve).toBe(12);
    expect(fan.spatial.occupiesSpace).toBe(false);

    const defaultFan = createRowBlock({
      name: "FanDefault",
      rows: 2,
      cols: 4,
      layout: "fan",
    });
    expect(defaultFan.block.fanAngle).toBe(90);
  });

  it("creates round table, rect table, standing zone, and stage block presets", () => {
    const round = createRoundTable({ name: "R1" });
    expect(round.block.tableShape).toBe("circle");
    expect(round.block.w).toBe(56);
    expect(round.block.capacity).toBe(10);

    const customRound = createRoundTable({
      name: "R2",
      diameter: 80,
      seats: 12,
      x: 5,
      y: 6,
      band: "1",
      rotation: 45,
      spatial: { pickable: false },
    });
    expect(customRound.block.w).toBe(80);
    expect(customRound.spatial.pickable).toBe(false);

    const rect = createRectTable({ name: "T1", width: 100, depth: 50 });
    expect(rect.block.tableShape).toBe("rect");
    expect(rect.block.capacity).toBe(8);

    const standing = createStandingZone({
      name: "Pit",
      width: 200,
      depth: 100,
      capacity: 150,
    });
    expect(standing.block.kind).toBe("standing");
    expect(standing.spatial.occupiesSpace).toBe(false);
    expect(standing.spatial.reserveFootprint).toBe(true);

    const stage = createStage({ name: "Stage", width: 300, depth: 120 });
    expect(stage.block.kind).toBe("stage");
    expect(stage.spatial.protected).toBe(true);
  });
});

describe("venue-seating metric entity presets", () => {
  it("creates stage, standing zone, round table, and rect table entities", () => {
    const stage = createStageEntity({
      id: "st-1",
      floorId: "f1",
      name: "Main Stage",
      width: 12,
      depth: 6,
    });
    expect(stage.kind).toBe("stage");
    expect(stage.height).toBe(1);
    expect(stage.appearance?.symbol).toBe("platform");
    expect(stage.spatial?.protected).toBe(true);

    const zone = createStandingZoneEntity({
      id: "sz-1",
      floorId: "f1",
      name: "Floor GA",
      width: 10,
      depth: 8,
      capacity: 200,
      position: { x: 1, y: 0, z: 2 },
      rotation: 30,
      height: 0.1,
      styleId: "ga",
      color: "#123456",
      spatial: { reserveFootprint: true },
    });
    expect(zone.kind).toBe("standing");
    expect(zone.capacity).toBe(200);
    expect(zone.appearance?.color).toBe("#123456");

    const rt = createRoundTableEntity({
      id: "rt-1",
      floorId: "f1",
      name: "VIP 1",
      diameter: 1.8,
    });
    expect(rt.kind).toBe("table");
    expect(rt.width).toBe(1.8);
    expect(rt.appearance?.tableShape).toBe("circle");

    const rect = createRectTableEntity({
      id: "tr-1",
      floorId: "f1",
      name: "Board 1",
      width: 3,
      depth: 1.2,
    });
    expect(rect.kind).toBe("table");
    expect(rect.depth).toBe(1.2);
    expect(rect.appearance?.tableShape).toBe("rect");
  });
});
