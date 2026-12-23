import {
  EnvironmentId,
  MessageId,
  ProjectId,
  type SharedContentBody,
  type SharedContentItem,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { assistantCitationFromLocation } from "../../lib/assistantCitationNavigation";
import { SharedContentList } from "./SharedContentPage";

const environmentId = EnvironmentId.make("environment-local");
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const item = (
  id: string,
  sharedAt: string,
  body: SharedContentBody,
  sender: SharedContentItem["sender"] = { type: "bot" },
): SharedContentItem => ({
  id,
  threadId: ThreadId.make("trip"),
  messageId: MessageId.make(`message-${id}`),
  sharedAt,
  sender,
  role: sender.type === "bot" ? "assistant" : "user",
  sizeBytes: null,
  durationMs: null,
  body,
});
const photo = (name: string, sharedAt: string) =>
  item(name, sharedAt, {
    kind: "media",
    mediaType: "image",
    name: `${name}.png`,
    mimeType: "image/png",
    caption: name,
    source: { type: "url", url: PIXEL },
  });

const list = (items: ReadonlyArray<SharedContentItem>, more = false) => ({
  items,
  loaded: true,
  loadingMore: false,
  nextCursor: more ? "older" : null,
  failed: false,
  loadMore: vi.fn(),
  retry: vi.fn(),
});

describe("SharedContentList", () => {
  it("opens a photo full screen and steps to older ones", async () => {
    const photos = list(
      [
        photo("Sunset", "2026-12-20T12:00:00.000Z"),
        photo("Harbour", "2026-12-19T12:00:00.000Z"),
        photo("Old town", "2026-11-02T12:00:00.000Z"),
      ],
      true,
    );
    await using screen = await render(
      <SharedContentList
        kind="media"
        environmentId={environmentId}
        projectId={ProjectId.make("scout")}
        botName="Scout"
        list={photos}
      />,
    );
    // A month to a section, newest first.
    await expect.element(screen.getByRole("heading")).toHaveLength(2);
    // The end of a short list is already in view, so the next page is on its way.
    await vi.waitFor(() => expect(photos.loadMore).toHaveBeenCalled());

    await userEvent.click(screen.getByRole("button", { name: /^Sunset\. Photo from Scout/ }));
    await expect.element(page.getByText(/^Sunset · Scout, /)).toBeVisible();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(page.getByText(/^Harbour · Scout, /)).toBeVisible();
  });

  it("opens links on their site and shows any item in its conversation", async () => {
    await using screen = await render(
      <SharedContentList
        kind="link"
        environmentId={environmentId}
        projectId={ProjectId.make("scout")}
        botName="Scout"
        list={list([
          item(
            "hotel",
            "2026-12-20T12:00:00.000Z",
            { kind: "link", url: "https://hotel.example.com/rooms", title: "The hotel" },
            { type: "user" },
          ),
        ])}
      />,
    );
    const link = screen.getByRole("link", { name: /The hotel/ });
    await expect.element(link).toHaveAttribute("href", "https://hotel.example.com/rooms");
    await expect.element(screen.getByText("You · hotel.example.com/rooms")).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Show in conversation" }));
    await vi.waitFor(() =>
      expect(screen.router?.state.location.pathname).toBe(`/${environmentId}/trip`),
    );
    expect(assistantCitationFromLocation(screen.router!.state.location.href)).toMatchObject({
      messageId: "message-hotel",
      role: "user",
    });
  });
});
