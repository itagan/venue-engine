import { expect, it } from "vitest";
import { getSeatPitchStats, type VenueSeat } from "@itagan/venue-engine";
import {
  projectViewerRowRail,
  type RowRailProjectionContext,
} from "../../packages/venue-renderer/src/viewer-row-rail";
function seat(
  id: number,
  x: number,
  z = 0,
  extra: Partial<VenueSeat> = {},
): VenueSeat {
  return {
    id: String(id),
    entityId: "e",
    floorId: "f",
    columnIndex: id,
    rowLabel: " A ",
    seatLabel: String(id),
    position: { x, y: 8, z },
    rotation: 0,
    accessible: false,
    companion: false,
    aisleBefore: false,
    ...extra,
  };
}
it("counts each physical gap once across shuffled, rotated and mixed rows", () => {
  const seats = [
    seat(0, 0),
    seat(1, 3, 4),
    seat(2, 7, 4),
    seat(3, 8, 4, { aisleBefore: true }),
    seat(4, 9, 4),
    seat(0, 0, 0, { entityId: "other", floorId: "g" }),
    seat(1, 0, 6, { entityId: "other", floorId: "g" }),
  ].reverse();
  const doc = { seats };
  expect(getSeatPitchStats(doc)).toEqual({
    min: 1,
    median: 4.5,
    sampleCount: 4,
  });
  expect(getSeatPitchStats(doc, { floorId: "f" })).toEqual({
    min: 1,
    median: 4,
    sampleCount: 3,
  });
  expect(getSeatPitchStats(doc, { entityId: "other" })).toEqual({
    min: 6,
    median: 6,
    sampleCount: 1,
  });
  expect(
    getSeatPitchStats(doc, { floorId: "g", entityId: "e" }),
  ).toBeUndefined();
  expect(seats[0].entityId).toBe("other");
});
it("rejects ambiguous columns, missing pairs, tables without columns and invalid distances", () => {
  expect(
    getSeatPitchStats({
      seats: [
        seat(0, 0),
        seat(1, 1),
        seat(1, 2),
        seat(2, 3),
        seat(4, 4),
        seat(5, NaN),
        seat(6, 9),
        seat(7, 9),
        seat(8, 11, 0, { rowIndex: 2 }),
        seat(9, 12, 0, { columnIndex: undefined }),
        seat(10, 1, 1, { autoRow: "B" }),
      ],
    }),
  ).toBeUndefined();
  expect(getSeatPitchStats({ seats: [] })).toBeUndefined();
});
it("matches uncached grouping through camera, entity, floor and formatter changes", () => {
  const seats = Array.from({ length: 900 }, (_, i) =>
    seat(i, (i % 30) * 7, Math.floor(i / 30) * 8 + (i % 3), {
      rowLabel: i % 51 === 0 ? "" : " R" + (i % 9),
      entityId: i % 2 ? "a" : "b",
      floorId: i % 17 ? "f" : "g",
    }),
  );
  let dx = 0,
    dy = 0;
  const ctx: RowRailProjectionContext = {
    floor: "f",
    screenWidth: 190,
    screenHeight: 74,
    scale: 1,
    metersPerUnit: 1,
    seats,
    placeOwner: new Set(seats.slice(4).map((s) => s.id)),
    toGlobal: () => ({ x: dx, y: dy }),
    cache: {},
  };
  const check = () => {
    const expected = projectViewerRowRail({ ...ctx, cache: undefined });
    expect(projectViewerRowRail(ctx)).toEqual(expected);
    expect(projectViewerRowRail(ctx)).toEqual(expected);
  };
  for (const floor of ["f", "g", "f"]) {
    ctx.floor = floor;
    for (const entityId of [undefined, "b", undefined]) {
      ctx.entityId = entityId;
      for (const anchor of [
        "viewport-left",
        "viewport-right",
        "row-center",
        { screenX: 70 },
      ] as const) {
        ctx.anchor = anchor;
        dx -= 2;
        dy = -(Math.abs(dy) + 21) % 170;
        ctx.scale = ctx.scale === 1 ? 1.2 : 1;
        check();
      }
    }
  }
  let label = "one";
  ctx.formatRowLabel = () => label;
  ctx.filter = (s) => s.entityId === "b";
  check();
  label = "two";
  check();
  expect(projectViewerRowRail(ctx)[0]?.rowLabel).toBe("two");
  ctx.filter = () => false;
  check();
  ctx.filter = undefined;
  ctx.formatRowLabel = undefined;
  check();
});

it("keeps neighbouring blocks as obstacles without using their seats as anchors", () => {
  const ctx: RowRailProjectionContext = {
    cache: {},
    floor: "f",
    screenWidth: 100,
    screenHeight: 60,
    scale: 1,
    metersPerUnit: 1,
    seats: [seat(0, 10, 35, { entityId: "other" }), seat(1, 50, 35)],
    placeOwner: new Set(["0", "1"]),
    toGlobal: (p) => p,
  };
  for (let pass = 0; pass < 2; pass++)
    expect(
      projectViewerRowRail(ctx, { entityId: "e", anchor: "viewport-left" })[0],
    ).toMatchObject({
      screenX: 50,
      seatCount: 1,
      clearLeftPx: 40,
      recommendedSide: "right",
    });
});

it("preserves input order and rejects both neighbors of a duplicate column", () => {
  const other = (i: number) => seat(i, i * 2, 1, { rowIndex: 1 });
  const seats = [
    seat(0, 0),
    other(2),
    seat(1, 3),
    other(0),
    seat(3, 7),
    seat(1, 5),
    other(1),
    seat(2, 6),
    seat(4, 9, 0, { aisleBefore: true }),
  ];
  const before = seats.slice();
  expect(getSeatPitchStats({ seats })).toEqual({
    min: 1,
    median: 2,
    sampleCount: 3,
  });
  expect(seats).toEqual(before);
});

it("keeps filtered seat visibility and tie order on the all-projected fast path", () => {
  const seats = [
    seat(0, 4, 8),
    seat(1, 6, 8),
    seat(2, 9, 9, { entityId: "e2", rowLabel: "A" }),
  ];
  const ctx: RowRailProjectionContext = {
    floor: "f",
    screenWidth: 100,
    screenHeight: 100,
    scale: 1,
    metersPerUnit: 1,
    seats,
    toGlobal: (p) => p,
    anchor: { screenX: 5 },
    cache: {},
  };
  const result = projectViewerRowRail(ctx);
  expect(result[0]).toMatchObject({
    screenX: 4,
    seatCount: 3,
    entityIds: ["e", "e2"],
  });
  expect(projectViewerRowRail(ctx)).toEqual(result);
  expect(
    projectViewerRowRail({
      ...ctx,
      cache: undefined,
      placeOwner: new Set(["1"]),
    })[0],
  ).toMatchObject({ screenX: 6, seatCount: 1 });
});

it("keeps foreign clearance for partial rows and skips it for rows shared by all entities", () => {
  const seats = [
    seat(0, 10, 20),
    seat(1, 30, 20, { entityId: "other" }),
    seat(2, 50, 20, { rowLabel: "B" }),
    seat(3, 70, 20, { entityId: "other", rowLabel: " " }),
  ];
  const ctx: RowRailProjectionContext = {
    floor: "f",
    screenWidth: 100,
    screenHeight: 60,
    scale: 1,
    metersPerUnit: 1,
    seats,
    toGlobal: (p) => p,
    cache: {},
    anchor: "viewport-left",
  };
  for (let i = 0; i < 2; i++) {
    const [shared, partial] = projectViewerRowRail(ctx);
    expect(shared.entityIds).toEqual(["e", "other"]);
    expect(shared.clearRightPx).toBeUndefined();
    expect(partial).toMatchObject({ clearLeftPx: 20, clearRightPx: 20 });
  }
  const [merged] = projectViewerRowRail(ctx, { formatRowLabel: () => "K" });
  expect(merged).toMatchObject({ seatCount: 4, entityIds: ["e", "other"] });
  expect(projectViewerRowRail(ctx)).toHaveLength(2);
});
