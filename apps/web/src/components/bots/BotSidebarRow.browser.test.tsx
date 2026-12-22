import type { BotRow } from "@t3tools/client-runtime/state/bot-list";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { BotHoverCard } from "./BotHoverCard";
import { BotSidebarRow } from "./BotSidebarRow";
import { SidebarDnd } from "./SidebarSections";
import { useBotHoverCard } from "./useBotHoverCard";
import { useSidebarBranches } from "./useSidebarBranches";

const environmentId = EnvironmentId.make("environment-vps");

function botRow(name: string, overrides: Partial<BotRow> = {}): BotRow {
  const id = name.toLowerCase();
  return {
    key: `${environmentId}:${id}`,
    environmentId,
    machineLabel: "VPS",
    projectId: ProjectId.make(id),
    name,
    avatar: null,
    mainThreadId: ThreadId.make(`${id}-main`),
    lastMessagePreview: "Found three flights",
    lastMessageFromUser: false,
    status: "idle",
    waiting: null,
    unread: false,
    lastActivityAt: "2026-06-01T00:00:00.000Z",
    activityThreadCount: 0,
    madeBy: null,
    pinnedAt: null,
    ...overrides,
  };
}

function Rows(props: {
  readonly rows: ReadonlyArray<BotRow>;
  readonly onOpen: (row: BotRow) => void;
  readonly openBot?: BotRow;
  readonly view?: string;
}) {
  const openKey = props.openBot?.key ?? null;
  const branches = useSidebarBranches(openKey);
  const card = useBotHoverCard(props.view ?? "home");
  return (
    <SidebarDnd sections={[]}>
      <ul {...branches.listProps}>
        {props.rows.map((row) => (
          <BotSidebarRow
            key={row.key}
            row={row}
            sectionId={null}
            pinned={false}
            density="regular"
            place={{
              page: openKey === null ? "home" : "conversation",
              botKey: openKey,
              threadId: props.openBot?.mainThreadId ?? null,
              artifactId: null,
            }}
            waiting={0}
            jumpLabel={null}
            machine={null}
            branches={branches}
            card={card}
            onNavigate={undefined}
            onOpen={() => props.onOpen(row)}
            menuOpen={false}
            onContextMenu={vi.fn()}
          />
        ))}
      </ul>
      <BotHoverCard state={card} rows={props.rows} machineOf={() => null} onNavigate={undefined} />
    </SidebarDnd>
  );
}

describe("BotSidebarRow", () => {
  it("opens a bot's main thread, or starts one when it has none", async () => {
    const onOpen = vi.fn();
    const fresh = botRow("Fresh", { mainThreadId: null, lastMessagePreview: null });
    await using screen = await render(<Rows rows={[botRow("Scout"), fresh]} onOpen={onOpen} />);

    await userEvent.click(screen.getByRole("link", { name: "Scout, Found three flights" }));
    await vi.waitFor(() =>
      expect(screen.router?.state.location.pathname).toBe(`/${environmentId}/scout-main`),
    );

    await userEvent.click(screen.getByRole("button", { name: "Fresh", exact: true }));
    expect(onOpen).toHaveBeenCalledWith(fresh);
  });

  it("shows a bot's card from the keyboard, and Esc gives the focus back", async () => {
    await using screen = await render(<Rows rows={[botRow("Scout")]} onOpen={vi.fn()} />);
    const row = screen.getByRole("link", { name: /^Scout/ });
    const card = page.getByRole("group", { name: "Scout’s conversations and artifacts" });
    const behind = vi.fn();
    using _behind = {
      [Symbol.dispose]: () => window.removeEventListener("keydown", behind),
    };
    window.addEventListener("keydown", behind);

    row.element().focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(card).toBeVisible();
    expect(card.element().contains(document.activeElement)).toBe(true);

    behind.mockClear();
    await userEvent.keyboard("{Escape}");
    await expect.element(card).not.toBeInTheDocument();
    await expect.element(row).toHaveFocus();
    // The chat behind stops a running reply on Esc.
    expect(behind).not.toHaveBeenCalled();
  });

  it("takes a bot's card away with its view, for good", async () => {
    const rows = [botRow("Scout")];
    await using screen = await render(<Rows rows={rows} view="shown" onOpen={vi.fn()} />);
    const card = page.getByRole("group", { name: "Scout’s conversations and artifacts" });
    await userEvent.hover(screen.getByRole("link", { name: /^Scout/ }));
    await expect.element(card).toBeVisible();

    await screen.rerender(<Rows rows={rows} view="hidden" onOpen={vi.fn()} />);
    await expect.element(card).not.toBeInTheDocument();
    await screen.rerender(<Rows rows={rows} view="shown" onOpen={vi.fn()} />);
    await expect.element(screen.getByRole("link", { name: /^Scout/ })).toBeVisible();
    expect(card.query()).toBeNull();
  });

  it("leaves the list where it was scrolled to while its bots are pointed at", async () => {
    const rows = ["Ada", "Bo", "Cy", "Dot", "Eve", "Fay"].map((name) => botRow(name));
    const container = document.createElement("div");
    container.style.cssText = "height: 120px; overflow-y: auto";
    await using screen = await render(<Rows rows={rows} openBot={rows[0]!} onOpen={vi.fn()} />, {
      container,
    });
    // From here on the pointer is in the list, which holds off scrolling to the open bot.
    await userEvent.hover(screen.getByRole("link", { name: /^Bo/ }));
    container.scrollTop = container.scrollHeight;
    const scrolledTo = container.scrollTop;
    expect(scrolledTo).toBeGreaterThan(40);

    await userEvent.hover(screen.getByRole("link", { name: /^Eve/ }));
    await expect
      .element(page.getByRole("group", { name: "Eve’s conversations and artifacts" }))
      .toBeVisible();
    expect(container.scrollTop).toBe(scrolledTo);
  });
});
