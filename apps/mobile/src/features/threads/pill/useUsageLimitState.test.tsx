import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

type ButtonProps = { label: string; disabled?: boolean; onPress: () => void };

vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../ChatGptUsageLimitNotice", () => ({ ChatGptUsageLimitNotice: () => null }));
vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../../components/ui/Dialog", () => ({ alert: vi.fn() }));
vi.mock("../../../components/ui/Button", () => ({
  Button: ({ label, disabled, onPress }: ButtonProps) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../../state/threads", () => ({ threadEnvironment: { updateMetadata: {} } }));
vi.mock("../../../state/use-atom-command", () => ({ useAtomCommand: () => vi.fn() }));

import { useUsageLimitState } from "./useUsageLimitState";

const DAY_MS = 24 * 60 * 60 * 1000;

function LimitPill(props: { readonly thread: EnvironmentThreadShell }) {
  const state = useUsageLimitState(props.thread, "env-1" as EnvironmentId);
  return (
    <>
      <p>{state?.detail}</p>
      {state?.card}
    </>
  );
}

it("offers Resume now and drops Snooze once a reset more than 24.8 days away passes", () => {
  using _timers = { [Symbol.dispose]: () => vi.useRealTimers() };
  vi.useFakeTimers({ now: 0 });
  const thread = {
    id: "thread-1",
    updatedAt: new Date(0).toISOString(),
    snoozedUntil: null,
    latestRun: { runId: "run-1", completedAt: new Date(0).toISOString() },
    limitRecovery: null,
    runtime: {
      status: "failed",
      lastErrorClass: "usage_limit",
      usageLimitResetAt: new Date(30 * DAY_MS).toISOString(),
    },
  } as unknown as EnvironmentThreadShell;
  const container = document.createElement("div");
  const root = createRoot(container);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  act(() => root.render(<LimitPill thread={thread} />));
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((entry) => entry.textContent === label);
  expect(button("Resume at reset")).toBeDefined();
  expect(button("Snooze until reset")?.disabled).toBe(false);
  expect(container.querySelector("p")?.textContent).toMatch(/^Resets /);

  act(() => vi.advanceTimersByTime(30 * DAY_MS));

  expect(button("Resume now")).toBeDefined();
  expect(button("Snooze until reset")?.disabled).toBe(true);
  expect(container.querySelector("p")?.textContent).toMatch(/^Reset /);
});
