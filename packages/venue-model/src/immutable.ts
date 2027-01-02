// Only for owned plain data and previously sealed SDK branches.
export function immutable<T>(input: T): T {
  if (!input || typeof input !== "object" || Object.isFrozen(input))
    return input;
  Object.freeze(input);
  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i++) immutable(input[i]);
  } else {
    const record = input as Record<string, unknown>;
    for (const key in record) {
      if (Object.prototype.hasOwnProperty.call(record, key))
        immutable(record[key]);
    }
  }
  return input;
}
