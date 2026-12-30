<script setup lang="ts">
import { ref } from "vue";
import { createVisualFeed } from "@itagan/venue-engine/scene";

const steps = [
  [10, true, "先建立基线。"],
  [11, false, "连续增量可以生效。"],
  [13, false, "缺少 12，开始补拉。"],
  [15, false, "等待期间又有更新，最低修订升到 15。"],
  [13, true, "补拉返回的快照已经过期，仍需重拉。"],
  [15, true, "快照达到门槛，恢复增量。"],
  [14, false, "迟到消息不会覆盖已确认状态。"],
  [16, false, "继续接收下一条增量。"],
] as const;
const notifications = ref(0);
const feed = createVisualFeed(
  "show-a",
  {
    setSeatStates() {},
    patchSeatStates() {},
  },
  {
    onResync() {
      notifications.value++;
    },
  },
);
const rows = ref<
  {
    label: string;
    result: string;
    revision: number;
    required?: number;
    note: string;
  }[]
>([]);
function advance() {
  const step = steps[rows.value.length];
  if (!step) return;
  const [revision, full, note] = step;
  const result = feed.push({ scope: "show-a", revision, changes: [] }, full);
  rows.value.push({
    label: (full ? "全量 " : "增量 ") + revision,
    result,
    revision: feed.revision,
    required: feed.requiredSnapshotRevision,
    note,
  });
}
function reset() {
  feed.reset();
  notifications.value = 0;
  rows.value = [];
}
</script>

<template>
  <section class="feed" aria-label="状态流交互演示">
    <div class="actions">
      <button :disabled="rows.length === steps.length" @click="advance">
        {{
          rows.length === steps.length
            ? "演示结束"
            : "发送" +
              (steps[rows.length][1] ? "全量 " : "增量 ") +
              steps[rows.length][0]
        }}
      </button>
      <button @click="reset">重新开始</button>
      <span
        >{{ rows.length }} / {{ steps.length }} · 补拉通知
        {{ notifications }} 次</span
      >
    </div>
    <p aria-live="polite">
      {{
        rows.at(-1)?.note ??
        "尚未收到全量。点击发送，逐步观察真实 SDK 的返回值。"
      }}
    </p>
    <table v-if="rows.length">
      <thead>
        <tr>
          <th>输入</th>
          <th>返回值</th>
          <th>已确认</th>
          <th>最低全量</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.label">
          <td>{{ row.label }}</td>
          <td>
            <code>{{ row.result }}</code>
          </td>
          <td>{{ row.revision }}</td>
          <td>{{ row.required ?? "—" }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.feed {
  padding: 16px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
}
.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 14px;
}
button {
  padding: 6px 12px;
  border-radius: 7px;
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}
button:first-child {
  color: var(--vp-button-brand-text);
  background: var(--vp-button-brand-bg);
}
button:disabled {
  opacity: 0.65;
}
.feed p {
  margin: 12px 0 0;
}
.feed table {
  margin: 12px 0 0;
  font-variant-numeric: tabular-nums;
}
.feed :is(td, th) {
  padding: 5px 8px;
  white-space: nowrap;
}
</style>
