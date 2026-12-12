import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ArtifactReference, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { StackActions, useNavigation } from "@react-navigation/native";
import { Pressable, View, type ColorValue } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { useArtifacts } from "../../state/artifacts";
import { useQuietThreadShell } from "../../state/entities";
import { ArtifactThumbnail } from "./ArtifactThumbnail";

/** The card an `artifact` tool call leaves in its thread; opens the artifact. */
export function ThreadArtifactCard(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly artifact: ArtifactReference;
  readonly iconColor: ColorValue;
}) {
  const navigation = useNavigation();
  const projectId = useQuietThreadShell(
    scopeThreadRef(props.environmentId, props.threadId),
  )?.projectId;
  const { artifact } = props;
  const thumbnails = useArtifacts(props.environmentId)
    .artifacts.find((candidate) => candidate.id === artifact.artifactId)
    ?.versions.find((candidate) => candidate.version === artifact.version)?.thumbnails;
  return (
    <View className="mb-2 px-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${artifact.title}, version ${artifact.version}`}
        disabled={projectId === undefined}
        className="min-h-14 flex-row items-center gap-3 rounded-xl border border-border/60 bg-card px-3 py-2.5 active:opacity-70"
        onPress={() => {
          if (projectId === undefined) return;
          navigation.dispatch(
            StackActions.push("Artifact", {
              environmentId: String(props.environmentId),
              projectId: String(projectId),
              artifactId: String(artifact.artifactId),
              version: String(artifact.version),
            }),
          );
        }}
      >
        <View className="w-16">
          <ArtifactThumbnail
            environmentId={props.environmentId}
            thumbnails={thumbnails}
            className="rounded-md"
            iconSize={18}
          />
        </View>
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="font-t3-medium text-base text-foreground">
            {artifact.title}
          </Text>
          <Text className="text-xs text-foreground-muted">Version {artifact.version}</Text>
        </View>
        <SymbolView name="chevron.right" size={13} tintColor={props.iconColor} type="monochrome" />
      </Pressable>
    </View>
  );
}
