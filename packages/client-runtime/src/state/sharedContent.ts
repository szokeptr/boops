// @effect-diagnostics globalDate:off - Month headings follow the reader's own time zone.
import {
  type AssetResource,
  type EnvironmentId,
  type ProjectId,
  type SharedContentBody,
  type SharedContentItem,
  type SharedContentKind,
  type SharedContentPage,
  type SharedContentSender,
  WS_METHODS,
} from "@t3tools/contracts";
import { Atom, AsyncResult, type AtomRegistry } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { formatAttachmentSize } from "./attachments.ts";
import {
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
  selectEnvironmentQueryData,
} from "./runtime.ts";

const PAGE_SIZE = 60;
const LIST_IDLE_TTL_MS = 10 * 60_000;

export interface SharedContentTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly kind: SharedContentKind;
}

/** What was shared with a bot: a live summary, and its photos, files and links by page. */
export function createSharedContentEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const summary = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "environment-data:shared-content:summary",
    tag: WS_METHODS.sharedContentSubscribeSummary,
  });
  const page = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:shared-content:page",
    tag: WS_METHODS.sharedContentList,
    staleTimeMs: 30_000,
    // Something newly shared changes the newest page; the list below bridges what it pushes out.
    refreshTrigger: ({ environmentId, input }) =>
      input.cursor === undefined
        ? Atom.make((get) =>
            selectEnvironmentQueryData(
              get(summary({ environmentId, input: { projectId: input.projectId } })),
            ),
          )
        : undefined,
  });
  const pageOf = (
    { environmentId, projectId, kind }: SharedContentTarget,
    cursor: string | undefined,
  ) =>
    page({
      environmentId,
      input: { projectId, kind, limit: PAGE_SIZE, ...(cursor === undefined ? {} : { cursor }) },
    });
  const keyOf = ({ environmentId, projectId, kind }: SharedContentTarget) =>
    JSON.stringify([environmentId, projectId, kind]);
  const targetOf = (key: string): SharedContentTarget => {
    const [environmentId, projectId, kind] = JSON.parse(key) as [
      EnvironmentId,
      ProjectId,
      SharedContentKind,
    ];
    return { environmentId, projectId, kind };
  };
  // The pages asked for after the newest, kept a while so that coming back finds the same place.
  const olderFamily = Atom.family((key: string) =>
    Atom.make<ReadonlyArray<string>>([]).pipe(
      Atom.setIdleTTL(LIST_IDLE_TTL_MS),
      Atom.withLabel(`environment-data:shared-content:older:${key}`),
    ),
  );
  const listFamily = Atom.family((key: string) => {
    const target = targetOf(key);
    return Atom.make((get): SharedContentList => {
      const older = get(olderFamily(key));
      const newest = get(pageOf(target, undefined));
      const next = AsyncResult.getOrElse(newest, () => null)?.nextCursor ?? null;
      // What was shared since pushed items off the newest page, ahead of where the next one starts.
      const bridge =
        older.length > 0 && next !== null && next !== older[0] ? get(pageOf(target, next)) : null;
      return joinSharedContentPages(
        [newest, ...older.map((cursor) => get(pageOf(target, cursor)))],
        bridge,
      );
    }).pipe(Atom.withLabel(`environment-data:shared-content:list:${key}`));
  });
  return {
    summary,
    list: (target: SharedContentTarget) => listFamily(keyOf(target)),
    /** Adds the next page to a list on screen; does nothing while one is on its way. */
    loadMore: (registry: AtomRegistry.AtomRegistry, target: SharedContentTarget) => {
      const key = keyOf(target);
      const { nextCursor } = registry.get(listFamily(key));
      if (nextCursor !== null) registry.update(olderFamily(key), (older) => [...older, nextCursor]);
    },
    /** Asks again for the page that failed. */
    retry: (registry: AtomRegistry.AtomRegistry, target: SharedContentTarget) => {
      const key = keyOf(target);
      const cursors = [undefined, ...registry.get(olderFamily(key))];
      for (const cursor of cursors) {
        const page = pageOf(target, cursor);
        if (registry.get(page)._tag === "Failure") registry.refresh(page);
      }
    },
  };
}

type PageResult = AsyncResult.AsyncResult<SharedContentPage, unknown>;

export interface SharedContentList {
  readonly items: ReadonlyArray<SharedContentItem>;
  /** The newest page has arrived, so an empty list means nothing was shared. */
  readonly loaded: boolean;
  readonly loadingMore: boolean;
  /** Null once everything is loaded, and while a page is on its way or failed. */
  readonly nextCursor: string | null;
  readonly failed: boolean;
}

/** Pages as one list, newest first. Something shared again shows once, at its latest mention. */
export function joinSharedContentPages(
  results: ReadonlyArray<PageResult>,
  /** The page right after the newest, where that is no longer where the second one starts. */
  bridge: PageResult | null = null,
): SharedContentList {
  const items = new Map<string, SharedContentItem>();
  const add = (page: SharedContentPage | null) => {
    for (const item of page?.items ?? []) if (!items.has(item.id)) items.set(item.id, item);
  };
  let nextCursor: string | null = null;
  for (const [index, result] of results.entries()) {
    const page = AsyncResult.getOrElse(result, () => null);
    if (page === null) {
      const failed = result._tag === "Failure";
      return {
        items: [...items.values()],
        loaded: index > 0,
        loadingMore: index > 0 && !failed,
        nextCursor: null,
        failed,
      };
    }
    add(page);
    if (index === 0 && bridge !== null) add(AsyncResult.getOrElse(bridge, () => null));
    nextCursor = page.nextCursor;
  }
  return {
    items: [...items.values()],
    loaded: results.length > 0,
    loadingMore: false,
    nextCursor,
    failed: false,
  };
}

/**
 * What an open viewer steps through. Something shared meanwhile would move every item along, so
 * only older ones join.
 */
export function galleryItems<Item extends Pick<SharedContentItem, "id" | "sharedAt">>(
  opened: ReadonlyArray<Item>,
  latest: ReadonlyArray<Item>,
): ReadonlyArray<Item> {
  const oldest = opened.at(-1);
  if (oldest === undefined) return opened;
  const ids = new Set(opened.map((item) => item.id));
  return [
    ...opened,
    ...latest.filter((item) => !ids.has(item.id) && item.sharedAt <= oldest.sharedAt),
  ];
}

/** The asset that opens a shared photo, video or file; null when it lives on another site. */
export function sharedContentResource(
  item: Pick<SharedContentItem, "threadId"> & {
    readonly body: Exclude<SharedContentBody, { readonly kind: "link" }>;
  },
): Extract<AssetResource, { readonly _tag: "attachment" | "media-file" }> | null {
  const { body, threadId } = item;
  switch (body.source.type) {
    case "attachment":
      return {
        _tag: "attachment",
        attachmentId: body.source.attachmentId,
        ...(body.name ? { fileName: body.name } : {}),
        ...(body.mimeType ? { mimeType: body.mimeType } : {}),
      };
    case "path":
      return {
        _tag: "media-file",
        threadId,
        path: body.source.path,
        ...(body.kind === "file" ? { disposition: "attachment" as const } : {}),
      };
    case "url":
      return null;
  }
}

export function sharedContentSenderName(sender: SharedContentSender, botName: string): string {
  switch (sender.type) {
    case "user":
      return "You";
    case "bot":
      return botName;
    case "other":
      return sender.name;
  }
}

/** A file or link as a row's two lines: what it is, then where it goes or who shared it. */
export function sharedRowText(
  item: Pick<SharedContentItem, "sender" | "sizeBytes"> & {
    readonly body: Exclude<SharedContentBody, { readonly kind: "media" }>;
  },
  botName: string,
): { readonly title: string; readonly detail: string } {
  const { body, sender } = item;
  const sharedBy = sharedContentSenderName(sender, botName);
  // The bot shares most of it, so only others are named, unless there is nothing else to say.
  const by = sender.type === "bot" ? [] : [sharedBy];
  if (body.kind === "file") {
    const extension = /\.([a-z0-9]{1,8})$/i.exec(body.name)?.[1]?.toUpperCase() ?? "File";
    const size = item.sizeBytes === null ? [] : [formatAttachmentSize(item.sizeBytes)];
    return { title: body.name, detail: [...by, extension, ...size].join(" · ") };
  }
  const url = new URL(body.url);
  const path = decodeSafely(`${url.pathname}${url.search}${url.hash}`).replace(/\/$/, "");
  const address = `${url.host.replace(/^www\./, "")}${path}`;
  return body.title === null
    ? { title: address, detail: sharedBy }
    : { title: body.title, detail: [...by, address].join(" · ") };
}

const decodeSafely = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

/** When something was shared, as a list row shows it. */
export const sharedDay = (sharedAt: string) => dayFormat.format(new Date(sharedAt));

/** What a photo or video is, for people who cannot see it; file names rarely say. */
export function sharedMediaLabel(
  item: Pick<SharedContentItem, "sender" | "sharedAt"> & {
    readonly body: Extract<SharedContentBody, { readonly kind: "media" }>;
  },
  botName: string,
): string {
  const { body } = item;
  const kind = body.mediaType === "video" ? "Video" : "Photo";
  const from = sharedContentSenderName(item.sender, botName);
  const about = `${kind} from ${from === "You" ? "you" : from}, ${sharedDay(item.sharedAt)}`;
  return body.caption === null ? about : `${body.caption}. ${about}`;
}

/** A video's length as a clock, such as "1:07". */
export function sharedVideoLength(durationMs: number): string {
  const seconds = Math.max(1, Math.round(durationMs / 1_000));
  const pad = (value: number) => String(value).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}:${pad(seconds % 60)}`
    : `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(seconds % 60)}`;
}

export type SharedContentRow<Item> =
  | { readonly type: "month"; readonly key: string; readonly title: string }
  | { readonly type: "items"; readonly key: string; readonly items: ReadonlyArray<Item> };

/** Items under a heading per month, `columns` to a row. */
export function sharedContentRows<Item>(
  items: ReadonlyArray<Item>,
  options: {
    readonly columns: number;
    readonly now: Date;
    readonly at: (item: Item) => string;
    readonly key: (item: Item) => string;
  },
): ReadonlyArray<SharedContentRow<Item>> {
  const rows: SharedContentRow<Item>[] = [];
  let month: string | null = null;
  let open: Item[] = [];
  for (const item of items) {
    const at = new Date(options.at(item));
    const key = `${at.getFullYear()}-${at.getMonth() + 1}`;
    if (key !== month) {
      month = key;
      open = [];
      rows.push({ type: "month", key, title: monthTitle(at, options.now) });
    }
    if (open.length === 0 || open.length === options.columns) {
      open = [];
      rows.push({ type: "items", key: options.key(item), items: open });
    }
    open.push(item);
  }
  return rows;
}

const monthTitle = (at: Date, now: Date) =>
  at.toLocaleDateString(
    undefined,
    at.getFullYear() === now.getFullYear() ? { month: "long" } : { month: "long", year: "numeric" },
  );
