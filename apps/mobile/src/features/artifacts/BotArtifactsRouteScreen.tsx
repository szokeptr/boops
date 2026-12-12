import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { useArtifacts } from "../../state/artifacts";
import { useProject } from "../../state/entities";
import { ArtifactGrid } from "./ArtifactGrid";

type BotArtifactsRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly projectId: string;
}>;

/** The pages a bot keeps, or every bot's on the environment. */
export function BotArtifactsRouteScreen(props: BotArtifactsRouteScreenProps) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const environmentId = EnvironmentId.make(props.route.params.environmentId);
  const projectId = ProjectId.make(props.route.params.projectId);
  const project = useProject(scopeProjectRef(environmentId, projectId));
  const { artifacts, loaded, error } = useArtifacts(environmentId);
  const [scope, setScope] = useState<"bot" | "all">("bot");
  const shown = artifacts
    .filter((artifact) => scope === "all" || artifact.projectId === projectId)
    .map((artifact) => ({ environmentId, artifact }));

  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={project === null ? "Artifacts" : `${project.title} · Artifacts`}
        {...(navigation.canGoBack() ? { onBack: () => navigation.goBack() } : {})}
      />
      <ScreenContent surface="screen">
        <ArtifactGrid
          artifacts={shown}
          loaded={loaded}
          error={error}
          showBot={scope === "all"}
          bottomInset={Math.max(insets.bottom, 16) + 16}
          header={
            <View className="px-1.5 pb-2">
              <SegmentedControl
                size="compact"
                options={[
                  { value: "bot", label: project?.title ?? "This bot" },
                  { value: "all", label: "All bots" },
                ]}
                selected={scope}
                onSelect={setScope}
              />
            </View>
          }
        />
      </ScreenContent>
    </View>
  );
}
