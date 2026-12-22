import { describe, expect, it, vi } from "vitest";
import type { Graphics } from "pixi.js";
import type { VenueSpatialFeature } from "@itagan/venue-model";
import {
  DEFAULT_ROOM_STYLE,
  DEFAULT_SPATIAL_FEATURE_STYLES,
  drawDocumentSpatialLayers,
  drawRoomBounds,
  drawSpatialFeatures,
  featureCornersPx,
  roomRectPx,
} from "../../packages/venue-renderer/src/spatial-layer";

function makeMockGraphics() {
  return {
    visible: false,
    clear: vi.fn().mockReturnThis(),
    moveTo: vi.fn().mockReturnThis(),
    lineTo: vi.fn().mockReturnThis(),
    closePath: vi.fn().mockReturnThis(),
    fill: vi.fn().mockReturnThis(),
    stroke: vi.fn().mockReturnThis(),
  };
}

describe("spatial-layer room and features rendering", () => {
  it("computes room rect for center and northwest-floor origins", () => {
    expect(roomRectPx({ width: 20, depth: 10 }, 0.5)).toEqual({
      x: -20,
      y: -10,
      w: 40,
      h: 20,
    });
    expect(
      roomRectPx({ width: 20, depth: 10, origin: "northwest-floor" }, 0.5),
    ).toEqual({
      x: 0,
      y: 0,
      w: 40,
      h: 20,
    });
  });

  it("rotates feature corners clockwise in XZ -> XY projection", () => {
    const f: VenueSpatialFeature = {
      id: "f1",
      floorId: "f",
      role: "obstacle",
      name: "Wall",
      position: { x: 10, y: 0, z: 0 },
      rotation: 90,
      width: 4,
      depth: 2,
    };
    const pts = featureCornersPx(f, 1);
    expect(pts[0]!.x).toBeCloseTo(11, 5);
    expect(pts[0]!.y).toBeCloseTo(-2, 5);
    expect(pts[2]!.x).toBeCloseTo(9, 5);
    expect(pts[2]!.y).toBeCloseTo(2, 5);
  });

  it("draws room bounds with neutral default and hides when invisible or missing", () => {
    const g = makeMockGraphics();
    drawRoomBounds(
      g as unknown as Graphics,
      { width: 20, depth: 16 },
      true,
      0.5,
      1,
    );
    expect(g.visible).toBe(true);
    expect(g.fill).toHaveBeenCalledWith({
      color: DEFAULT_ROOM_STYLE.fill,
      alpha: DEFAULT_ROOM_STYLE.fillAlpha,
    });
    expect(g.stroke).toHaveBeenCalledWith({
      color: DEFAULT_ROOM_STYLE.stroke,
      width: DEFAULT_ROOM_STYLE.strokeWidth,
      alpha: DEFAULT_ROOM_STYLE.strokeAlpha,
    });

    drawRoomBounds(
      g as unknown as Graphics,
      { width: 20, depth: 16 },
      false,
      0.5,
      1,
    );
    expect(g.visible).toBe(false);
  });

  it("draws all VenueSpatialFeature roles on active floor only and honors edgeOnly", () => {
    const g = makeMockGraphics();
    const roles: VenueSpatialFeature["role"][] = [
      "boundary",
      "zone",
      "obstacle",
      "corridor",
      "entrance",
      "exit",
    ];
    const features: VenueSpatialFeature[] = [
      ...roles.map((role, i) => ({
        id: `feat-${role}`,
        floorId: "f1",
        role,
        name: role,
        position: { x: i * 5, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 3,
        edgeOnly: role === "zone" ? true : undefined,
      })),
      {
        id: "other-floor",
        floorId: "f2",
        role: "obstacle",
        name: "Other",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 4,
      },
    ];
    drawSpatialFeatures(
      g as unknown as Graphics,
      features,
      "f1",
      true,
      1,
      1,
      undefined,
    );
    expect(g.visible).toBe(true);
    // boundary has fillAlpha=0, zone has edgeOnly=true -> 4 fills, 6 strokes
    expect(g.fill).toHaveBeenCalledTimes(4);
    expect(g.stroke).toHaveBeenCalledTimes(6);
    expect(DEFAULT_SPATIAL_FEATURE_STYLES.entrance.stroke).toBe("#16a34a");
  });

  it("caches drawDocumentSpatialLayers by floor/theme/visibility/zoom key", () => {
    const room = makeMockGraphics();
    const feat = makeMockGraphics();
    const doc = {
      room: { width: 10, depth: 10 },
      features: [
        {
          id: "e1",
          floorId: "f1",
          role: "entrance" as const,
          name: "In",
          position: { x: 0, y: 0, z: -5 },
          rotation: 0,
          width: 2,
          depth: 1,
        },
      ],
    };
    const key1 = drawDocumentSpatialLayers(
      room as unknown as Graphics,
      feat as unknown as Graphics,
      doc,
      "f1",
      1,
      1,
      "",
      undefined,
      0,
      true,
      true,
    );
    expect(room.clear).toHaveBeenCalledTimes(1);
    const key2 = drawDocumentSpatialLayers(
      room as unknown as Graphics,
      feat as unknown as Graphics,
      doc,
      "f1",
      1,
      1,
      key1,
      undefined,
      0,
      true,
      true,
    );
    expect(key2).toBe(key1);
    expect(room.clear).toHaveBeenCalledTimes(1);
    const key3 = drawDocumentSpatialLayers(
      room as unknown as Graphics,
      feat as unknown as Graphics,
      doc,
      "f1",
      1,
      1,
      key2,
      undefined,
      1,
      true,
      true,
    );
    expect(key3).not.toBe(key2);
    expect(room.clear).toHaveBeenCalledTimes(2);
  });
});
