import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../../components/ui/AppText", () => ({ AppText: () => null }));

import { appAtomRegistry } from "../../../state/atom-registry";
import { useRunFailureState } from "./useRunFailureState";

const thread = (runId: string, runtime: Record<string, unknown>) =>
  ({
    latestRun: { runId },
    runtime: { status: "failed", lastError: "Refused (503)", ...runtime },
  }) as unknown as EnvironmentThreadShell;

function FailurePill(props: { readonly thread: EnvironmentThreadShell }) {
  const state = useRunFailureState(props.thread);
  return (
    <button type="button" onClick={state?.onDismiss}>
      {state?.label}
    </button>
  );
}

it("says why the newest turn failed until it is put away, and leaves limits to their own state", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  const label = (shown: EnvironmentThreadShell) => {
    act(() =>
      root.render(
        <RegistryContext value={appAtomRegistry}>
          <FailurePill thread={shown} />
        </RegistryContext>,
      ),
    );
    return container.textContent;
  };
  expect(label(thread("run-1", { lastErrorClass: "provider_error" }))).toBe("Refused (503)");
  expect(label(thread("run-1", { lastErrorClass: "usage_limit" }))).toBe("");
  expect(label(thread("run-1", { status: "running" }))).toBe("");

  expect(label(thread("run-1", {}))).toBe("Refused (503)");
  act(() => container.querySelector("button")?.click());
  expect(container.textContent).toBe("");
  expect(label(thread("run-2", {}))).toBe("Refused (503)");
});
