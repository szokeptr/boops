import type { EnvironmentId, SharedContentItem } from "@t3tools/contracts";
import { messageReplyCitation } from "@t3tools/shared/assistantCitations";
import { useNavigate } from "@tanstack/react-router";

import { assistantCitationNavigation } from "../../lib/assistantCitationNavigation";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentThreadShells } from "../../state/threads";

/** Opens the conversation at the message something was shared in, as clicking a reply's quote does. */
export function useShowSharedMessage(environmentId: EnvironmentId) {
  const navigate = useNavigate();
  return (item: Pick<SharedContentItem, "threadId" | "messageId" | "role">) => {
    const { threadId, messageId, role } = item;
    // A reply points at a whole message; its quote is never read here.
    const citation = messageReplyCitation({
      environmentId,
      threadId,
      messageId,
      markdown: messageId,
      ...(role === "user" ? { role } : {}),
    });
    if (citation === null) return;
    const thread = appAtomRegistry.get(
      environmentThreadShells.quietThreadShellAtom({ environmentId, threadId }),
    );
    void navigate(assistantCitationNavigation(citation, thread));
  };
}
