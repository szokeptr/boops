import type { EnvironmentId, SharedContentItem } from "@t3tools/contracts";

import { scopedThreadKey } from "../../lib/scopedEntities";
import { requestThreadMessageJump } from "../threads/threadMessageJump";
import { useSelectWorkspaceDetail } from "../workspace/useSelectWorkspaceDetail";

/** Opens the conversation at the message something was shared in. */
export function useShowSharedMessage(environmentId: EnvironmentId) {
  const selectDetail = useSelectWorkspaceDetail();
  return (item: Pick<SharedContentItem, "threadId" | "messageId">) => {
    requestThreadMessageJump(scopedThreadKey(environmentId, item.threadId), item.messageId);
    selectDetail({
      name: "Thread",
      params: { environmentId: String(environmentId), threadId: String(item.threadId) },
    });
  };
}
