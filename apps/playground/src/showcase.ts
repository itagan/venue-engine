import {
  findStandingOverlaps,
  toVenueDocument,
  type Plan,
  type SeatVisualState,
  type VenueDocument,
} from "@itagan/venue-engine";
import { numberConflict, seats } from "@itagan/venue-engine/core";
import {
  checkClearance,
  createSeatStateSync,
  toSpatialVolumes,
} from "@itagan/venue-engine/scene";
import type {
  ProjectedRowRailItem,
  RouteOverlay,
} from "@itagan/venue-engine/viewer";
import { contiguousRun } from "@itagan/venue-seating";

/** Recommend `count` contiguous available seats in the same entity and row. */
export function recommendContiguousSeats(
  doc: VenueDocument,
  blockedIds: ReadonlySet<string>,
  count: number,
): string[] {
  const candidates = doc.seats.filter(
    (s) => !s.disabled && !blockedIds.has(s.id),
  );
  const run = contiguousRun(
    candidates,
    count,
    (a, b) =>
      a.entityId === b.entityId &&
      a.rowLabel === b.rowLabel &&
      a.columnIndex !== undefined &&
      b.columnIndex === a.columnIndex + 1 &&
      !b.aisleBefore,
    (s) => Number(s.seatLabel) || 0,
  );
  return run.map((s) => s.id);
}

/** Run layout preflight checks (`numberConflict`, `findStandingOverlaps`, `checkClearance`). */
export function runEditorPreflight(plan: Plan): string[] {
  const doc = toVenueDocument(plan);
  const issues: string[] = [];

  for (const overlap of findStandingOverlaps(doc)) {
    issues.push(overlap.message);
  }
  for (const area of plan.areas) {
    const conflict = numberConflict(
      area.name,
      area.blocks.map((b) => ({ b, list: seats(b) })),
    );
    if (conflict) {
      issues.push(`座号重复：${conflict.label}`);
    }
  }
  const clearance = checkClearance(toSpatialVolumes(doc.entities), 0.6);
  for (const item of clearance.slice(0, 3)) {
    issues.push(
      `净距提示：${item.aLabel ?? item.aId} 与 ${item.bLabel ?? item.bId} 间距 ${item.gap.toFixed(2)}m`,
    );
  }
  return issues;
}

/** Render sticky row-rail items produced by `viewer.projectRowRail()` on left or right edge. */
export function renderRowRail(
  railEl: HTMLElement,
  items: readonly ProjectedRowRailItem[],
  side: "off" | "left" | "right",
): void {
  railEl.replaceChildren();
  railEl.hidden = side === "off" || items.length === 0;
  railEl.dataset.side = side;
  if (railEl.hidden) return;
  for (const item of items) {
    const pill = document.createElement("span");
    pill.className = "pg-rail-pill";
    pill.textContent = item.rowLabel;
    pill.style.top = `${item.screenY}px`;
    pill.style.height = `${Math.round(item.height)}px`;
    if (item.recommendedSide) {
      pill.dataset.recommendedSide = item.recommendedSide;
    }
    if (item.clearLeftPx !== undefined || item.clearRightPx !== undefined) {
      pill.title = `推荐侧: ${item.recommendedSide ?? "left"} (左隙 ${item.clearLeftPx !== undefined ? Math.round(item.clearLeftPx) + "px" : "无遮挡"}, 右隙 ${item.clearRightPx !== undefined ? Math.round(item.clearRightPx) + "px" : "无遮挡"})`;
    }
    railEl.appendChild(pill);
  }
}

/** Build a sample entrance-to-seat route overlay for `viewer.setRouteOverlays()`. */
export function buildSampleRoute(
  doc: VenueDocument,
  targetSeatId?: string,
): RouteOverlay[] {
  const target =
    (targetSeatId ? doc.seats.find((s) => s.id === targetSeatId) : undefined) ??
    doc.seats[Math.floor(doc.seats.length * 0.375)];
  if (!target) return [];
  const stage = doc.entities.find((e) => e.kind === "stage");
  const startX = stage
    ? stage.position.x - stage.width / 2 - 2
    : target.position.x - 6;
  const startZ = stage ? stage.position.z : target.position.z - 6;
  return [
    {
      id: "demo-entry-route",
      floorId: target.floorId,
      color: "#087764",
      startMarker: true,
      points: [
        { x: startX, z: startZ },
        { x: startX, z: target.position.z },
        { x: target.position.x, z: target.position.z },
      ],
    },
  ];
}

/** Build a small SVG data-URI avatar for demonstrating cross-backend `SeatOverlay.icon`. */
export const DEMO_AVATAR_ICON_URL =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#087764"/><circle cx="16" cy="12" r="5" fill="#fff"/><path d="M7 27c1.5-5 16.5-5 18 0" fill="#fff"/></svg>',
  );

/** Mount lazy-loaded 3D Three.js venue synchronized via `createSeatStateSync`. */
export async function mountThreeShowcase(
  host: HTMLElement,
  doc: VenueDocument,
  seatStates: ReadonlyMap<string, SeatVisualState>,
) {
  const { mountThreeVenue } = await import("@itagan/venue-three");
  const mounted = mountThreeVenue(host, doc);
  const sync = createSeatStateSync(mounted);
  sync.update(seatStates);
  mounted.fit(false);
  return {
    mounted,
    syncState(nextStates: ReadonlyMap<string, SeatVisualState>) {
      sync.update(nextStates);
    },
    destroy() {
      sync.reset();
      mounted.dispose();
    },
  };
}
