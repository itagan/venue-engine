// Hosts can opt into their own dependency tracking. Headless consumers need no runtime.
export interface Cell<T> {
  value: T;
}
export interface StateFactory {
  ref<T>(initial: T): Cell<T>;
  computed<T>(read: () => T): Readonly<Cell<T>>;
}
export const plainState: StateFactory = {
  ref: (value) => ({ value }),
  computed: (read) => ({
    get value() {
      return read();
    },
  }),
};
