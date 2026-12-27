import * as NodeV8 from "node:v8";
import * as NodeVM from "node:vm";

type Worklet = ((...args: never[]) => unknown) & { readonly __closure: object };

const isWorklet = (value: unknown): value is Worklet =>
  typeof value === "function" && "__closure" in value;

function pinnedBy(worklet: Worklet): ReadonlyArray<unknown> {
  return Object.values(worklet.__closure).flatMap((value: unknown) =>
    isWorklet(value) ? pinnedBy(value) : typeof value === "function" ? [value] : [],
  );
}

NodeV8.setFlagsFromString("--expose-gc");
const collectGarbage = NodeVM.runInNewContext("gc") as () => void;

/**
 * What react-native-worklets does to memory: the native copy of a worklet pins every plain function
 * in its closure while the worklet lives. A pinned function that reaches its worklet back is a
 * cycle no collector can see, so the component that made them never goes away.
 */
export function createWorkletPins() {
  let live: Array<{ readonly worklet: WeakRef<Worklet>; readonly pinned: ReadonlyArray<unknown> }> =
    [];
  return {
    reset: () => {
      live = [];
    },
    /** Handing the worklet to the UI thread. */
    register: (worklet: unknown) => {
      if (!isWorklet(worklet)) throw new Error("Not a worklet: the Babel plugin did not run.");
      live.push({ worklet: new WeakRef(worklet), pinned: pinnedBy(worklet) });
    },
    count: () => live.length,
    /** How many worklets still live once everything that can be freed has been. */
    survivors: async () => {
      for (let before = Infinity; live.length < before;) {
        before = live.length;
        // A WeakRef holds its target until the macrotask that read it ends.
        await new Promise((resolve) => setImmediate(resolve));
        collectGarbage();
        live = live.filter(({ worklet }) => worklet.deref() !== undefined);
      }
      return live.length;
    },
  };
}
