import { createVisualFeed } from "@itagan/venue-engine/scene";
import type { SeatVisualState } from "@itagan/venue-engine";

const available = { color: "#087764" };
const held = { color: "#b45309" };
const sold = { color: "#64748b" };
const scope = "demo-show";
const seatId = "A1";
const sequence = [
  [10, true, available],
  [11, false, held],
  [13, false, sold],
  [15, false, sold],
  [13, true, sold],
  [15, true, sold],
  [14, false, available],
  [16, false, available],
] as const;

function label(step: (typeof sequence)[number]) {
  return (step[1] ? "全量 " : "增量 ") + step[0];
}

export function mountFeedLab() {
  const root = document.querySelector<HTMLElement>("#feed")!;
  const advance = root.querySelector<HTMLButtonElement>("#advance")!;
  const reset = root.querySelector<HTMLButtonElement>("#reset-feed")!;
  const log = root.querySelector<HTMLTableSectionElement>("#feed-log")!;
  const status = root.querySelector<HTMLElement>("#feed-status")!;
  let cursor = 0;
  let resyncs = 0;
  let states = new Map<string, SeatVisualState>();
  const feed = createVisualFeed(
    scope,
    {
      setSeatStates(next) {
        states = new Map(next);
      },
      patchSeatStates(changes) {
        for (const [id, state] of changes) {
          if (state === null) states.delete(id);
          else states.set(id, state);
        }
      },
    },
    {
      onResync() {
        resyncs++;
      },
    },
  );

  function render() {
    const next = sequence[cursor];
    advance.disabled = !next;
    advance.textContent = next ? "发送" + label(next) : "批次已发送完毕";
    status.textContent = `补拉通知 ${resyncs} 次`;
  }

  advance.onclick = () => {
    const step = sequence[cursor];
    if (!step) return;
    const [revision, full, state] = step;
    const result = feed.push(
      { scope, revision, changes: [[seatId, state]] },
      full,
    );
    const color = states.get(seatId)?.color;
    const row = log.insertRow();
    for (const value of [
      label(step),
      result,
      feed.revision,
      feed.requiredSnapshotRevision ?? "—",
      color === sold.color
        ? "已售"
        : color === held.color
          ? "预留"
          : color === available.color
            ? "可用"
            : "—",
    ]) {
      row.insertCell().textContent = String(value);
    }
    cursor++;
    render();
  };

  reset.onclick = () => {
    feed.reset();
    states.clear();
    cursor = 0;
    resyncs = 0;
    log.replaceChildren();
    render();
  };

  root.hidden = false;
  render();
}
