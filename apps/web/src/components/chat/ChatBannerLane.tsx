import type { EnvironmentId, ProviderInstanceId, ServerProvider } from "@t3tools/contracts";
import type { Dispatch, SetStateAction } from "react";
import { ProviderStatusBanner } from "./ProviderStatusBanner";

/**
 * The banner pinned above the timeline. The dismiss handler is built here from plain values, so
 * a ChatView render that changes nothing about it leaves it cached.
 */
export function ChatBannerLane(props: {
  environmentId: EnvironmentId;
  providerStatus: ServerProvider | null;
  providerStatusBannerKey: string | null;
  setDismissedProviderStatusBannerKey: Dispatch<SetStateAction<string | null>>;
  onOpenProviderSetup: (instanceId: ProviderInstanceId) => void;
}) {
  const { providerStatus, providerStatusBannerKey, setDismissedProviderStatusBannerKey } = props;
  return (
    <div className="chat-banner-lane pointer-events-none absolute top-0 z-30 flex flex-col">
      <ProviderStatusBanner
        environmentId={props.environmentId}
        status={providerStatus}
        onDismiss={() => setDismissedProviderStatusBannerKey(providerStatusBannerKey)}
        onOpenProviderSetup={props.onOpenProviderSetup}
      />
    </div>
  );
}
