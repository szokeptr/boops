import type {
  ThreadLinkedPullRequest,
  ThreadPullRequestKey,
  ThreadPullRequestLink,
} from "@t3tools/contracts";

function keyOf(key: ThreadPullRequestKey): string {
  return `${key.host.trim().toLowerCase()}/${key.repository.trim().toLowerCase()}#${key.number}`;
}

export function threadPullRequestKeysEqual(
  left: ThreadPullRequestKey,
  right: ThreadPullRequestKey,
): boolean {
  return keyOf(left) === keyOf(right);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase() || "unknown";
  } catch {
    return "unknown";
  }
}

/** Older thread records stored one link; an explicit empty array means it was unlinked. */
export function threadPullRequestsOf(thread: {
  readonly pullRequests?: ReadonlyArray<ThreadPullRequestLink> | undefined;
  readonly linkedPullRequest?: ThreadLinkedPullRequest | null | undefined;
}): ReadonlyArray<ThreadPullRequestLink> {
  if (thread.pullRequests !== undefined) return thread.pullRequests;
  const linked = thread.linkedPullRequest;
  return linked == null
    ? []
    : [
        {
          host: hostOf(linked.url),
          repository: linked.repository.trim().toLowerCase(),
          number: linked.number,
          url: linked.url,
          source: "manual",
          linkedAt: "1970-01-01T00:00:00.000Z",
          snapshot: null,
          stack: null,
        },
      ];
}
