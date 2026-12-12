import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAllArtifacts } from "../../state/artifacts";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { useWorkspaceTabs } from "../workspace/WorkspaceTabsContext";
import { ArtifactGrid } from "./ArtifactGrid";

/** The Artifacts workspace tab: every bot's pages across the connected environments. */
export function ArtifactsTabScreen() {
  const insets = useSafeAreaInsets();
  const workspace = useWorkspaceTabs();
  const { artifacts, loaded, error } = useAllArtifacts();
  return (
    <SettingsScreen title="Artifacts" workspaceRoot>
      <ArtifactGrid
        artifacts={artifacts}
        loaded={loaded}
        error={error}
        showBot
        bottomInset={workspace?.bottomClearance ?? Math.max(insets.bottom, 16) + 16}
      />
    </SettingsScreen>
  );
}
