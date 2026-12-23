import type { EnvironmentId, SharedContentItem } from "@t3tools/contracts";
import { StackActions, useNavigation } from "@react-navigation/native";

import { scopedThreadKey } from "../../lib/scopedEntities";
import { requestThreadMessageJump } from "../threads/threadMessageJump";

/** Opens the conversation at the message something was shared in; Back returns to the list. */
export function useShowSharedMessage(environmentId: EnvironmentId) {
  const navigation = useNavigation();
  return (item: Pick<SharedContentItem, "threadId" | "messageId">) => {
    requestThreadMessageJump(scopedThreadKey(environmentId, item.threadId), item.messageId);
    navigation.dispatch(
      StackActions.push("Thread", {
        environmentId: String(environmentId),
        threadId: String(item.threadId),
      }),
    );
  };
}
