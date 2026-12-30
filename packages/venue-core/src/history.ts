const maxUnits = 16 * 1024 * 1024;
const chunk = 4096;

/**
 * 栈顶永远是可独立恢复的完整 JSON。其余项只存相对后一项的前后缀长度与替换文本，
 * 弹栈时还原新的栈顶。裁剪最早的记录不影响任何剩余步骤。
 */
export function remember(stack: string[], value: string) {
  // Keep the newest snapshot even if it fills the entire UTF-16 budget.
  if (value.length >= maxUnits) stack.length = 0;
  const previous = stack.at(-1);
  if (previous !== undefined) {
    let prefix = 0,
      suffix = 0;
    const length = Math.min(previous.length, value.length);
    // Compare long unchanged spans in bulk, then find the exact edit edges.
    while (
      prefix + chunk <= length &&
      previous.slice(prefix, prefix + chunk) ===
        value.slice(prefix, prefix + chunk)
    )
      prefix += chunk;
    while (
      prefix < length &&
      previous.charCodeAt(prefix) === value.charCodeAt(prefix)
    )
      prefix++;
    while (
      suffix + chunk <= length - prefix &&
      previous.slice(
        previous.length - suffix - chunk,
        previous.length - suffix,
      ) === value.slice(value.length - suffix - chunk, value.length - suffix)
    )
      suffix += chunk;
    while (
      suffix < length - prefix &&
      previous.charCodeAt(previous.length - 1 - suffix) ===
        value.charCodeAt(value.length - 1 - suffix)
    )
      suffix++;
    // 小变化时只保留差量。JSON 编码避免小切片长期占用原始大字符串。
    // Escaping the replacement can only increase its size. Avoid allocating
    // a delta that trim would immediately discard along with all older edits.
    if (previous.length - prefix - suffix + value.length > maxUnits)
      stack.length = 0;
    else if (prefix + suffix > 64) {
      const delta = JSON.stringify([
        prefix,
        suffix,
        previous.slice(prefix, previous.length - suffix),
      ]);
      if (delta.length < previous.length) stack[stack.length - 1] = delta;
    }
  }
  stack.push(value);
  trim(stack);
}
function trim(stack: string[]) {
  let remaining = maxUnits;
  for (let i = stack.length - 1; i >= 0; i--) {
    remaining -= stack[i].length;
    if (i < stack.length - 1 && (remaining < 0 || stack.length - i > 80)) {
      stack.splice(0, i + 1);
      break;
    }
  }
}
export function restore(stack: string[]) {
  const current = stack.pop()!;
  const encoded = stack.at(-1);
  if (encoded?.startsWith("[")) {
    const [prefix, suffix, middle] = JSON.parse(encoded) as [
      number,
      number,
      string,
    ];
    stack[stack.length - 1] =
      current.slice(0, prefix) +
      middle +
      current.slice(current.length - suffix);
    trim(stack);
  }
  return current;
}
