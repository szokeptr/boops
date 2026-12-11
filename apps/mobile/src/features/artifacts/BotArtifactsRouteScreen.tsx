import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { type Artifact, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { LegendList } from "@legendapp/list/react-native";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RelativeTime } from "../../components/RelativeTime";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useArtifacts } from "../../state/artifacts";
import { useProject, useProjects } from "../../state/entities";

type BotArtifactsRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly projectId: string;
}>;

type Row =
  | { readonly type: "bot"; readonly key: string; readonly name: string }
  | { readonly type: "artifact"; readonly key: string; readonly artifact: Artifact };

/** The pages a bot keeps, or every bot's on the environment grouped by bot. */
export function BotArtifactsRouteScreen(props: BotArtifactsRouteScreenProps) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const environmentId = EnvironmentId.make(props.route.params.environmentId);
  const projectId = ProjectId.make(props.route.params.projectId);
  const project = useProject(scopeProjectRef(environmentId, projectId));
  const projects = useProjects();
  const { artifacts, loaded, error } = useArtifacts(environmentId);
  const [scope, setScope] = useState<"bot" | "all">("bot");

  const rows = ((): ReadonlyArray<Row> => {
    if (scope === "bot") {
      return artifacts
        .filter((artifact) => artifact.projectId === projectId)
        .map((artifact) => ({ type: "artifact", key: artifact.id, artifact }));
    }
    const byBot = new Map<ProjectId, Artifact[]>();
    for (const artifact of artifacts) {
      const group = byBot.get(artifact.projectId);
      if (group) group.push(artifact);
      else byBot.set(artifact.projectId, [artifact]);
    }
    return [...byBot].flatMap(([botId, group]): Row[] => [
      {
        type: "bot",
        key: `bot:${botId}`,
        name:
          projects.find(
            (candidate) => candidate.environmentId === environmentId && candidate.id === botId,
          )?.title ?? "Unknown bot",
      },
      ...group.map((artifact): Row => ({ type: "artifact", key: artifact.id, artifact })),
    ]);
  })();

  const openArtifact = (artifact: Artifact) =>
    navigation.dispatch(
      StackActions.push("Artifact", {
        environmentId: String(environmentId),
        projectId: String(artifact.projectId),
        artifactId: String(artifact.id),
      }),
    );

  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title={project === null ? "Artifacts" : `${project.title} · Artifacts`}
        {...(navigation.canGoBack() ? { onBack: () => navigation.goBack() } : {})}
      />
      <ScreenContent surface="screen">
        <LegendList
          renderScrollComponent={Platform.OS === "ios" ? NativeScrollView : undefined}
          data={rows}
          keyExtractor={(row) => row.key}
          getItemType={(row) => row.type}
          renderItem={({ item }) =>
            item.type === "bot" ? (
              <Text className="px-3 pb-1 pt-4 font-t3-bold text-[13px] uppercase text-foreground-muted">
                {item.name}
              </Text>
            ) : (
              <ArtifactRow artifact={item.artifact} onOpen={openArtifact} />
            )
          }
          estimatedItemSize={64}
          recycleItems
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            paddingHorizontal: 8,
            paddingTop: 8,
            paddingBottom: Math.max(insets.bottom, 16) + 16,
          }}
          style={{ flex: 1 }}
          ListHeaderComponent={
            <View className="px-2 pb-2">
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
          ListEmptyComponent={
            error !== null ? (
              <EmptyState title="Artifacts unavailable" detail={error} variant="plain" />
            ) : loaded ? (
              <EmptyState
                title="No artifacts yet"
                detail="Pages a bot saves, or that you save from a conversation, show up here."
                variant="plain"
              />
            ) : null
          }
        />
      </ScreenContent>
    </View>
  );
}

function ArtifactRow(props: {
  readonly artifact: Artifact;
  readonly onOpen: (artifact: Artifact) => void;
}) {
  const { artifact } = props;
  const versions = artifact.versions.length;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={artifact.title}
      className="min-h-11 gap-0.5 rounded-xl px-3 py-3 active:opacity-70"
      onPress={() => props.onOpen(artifact)}
    >
      <View className="flex-row items-center gap-3">
        <Text numberOfLines={1} className="min-w-0 flex-1 font-t3-medium text-base text-foreground">
          {artifact.title}
        </Text>
        <Text className="text-xs tabular-nums text-foreground-muted">
          <RelativeTime timestamp={artifact.updatedAt} />
        </Text>
      </View>
      {artifact.description ? (
        <Text numberOfLines={2} className="text-sm text-foreground-muted">
          {artifact.description}
        </Text>
      ) : null}
      <Text className="text-xs text-foreground-muted">
        {versions === 1 ? "1 version" : `${versions} versions`}
      </Text>
    </Pressable>
  );
}
