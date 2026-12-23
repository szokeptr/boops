import { LegendList } from "@legendapp/list/react-native";
import { StackActions, useNavigation } from "@react-navigation/native";
import { useState, type ReactElement } from "react";
import { Platform, Pressable, View } from "react-native";

import { RelativeTime } from "../../components/RelativeTime";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { scopedProjectKey } from "../../lib/scopedEntities";
import type { EnvironmentArtifact } from "../../state/artifacts";
import { useProjects } from "../../state/entities";
import { useWorkspaceSettledContentWidth } from "../layout/workspace-content-width";
import { ArtifactThumbnail } from "./ArtifactThumbnail";

const MIN_CARD_WIDTH = 170;
const PADDING = 12;

/** Artifacts as thumbnail cards, two columns on a phone and more as the width allows. */
export function ArtifactGrid(props: {
  readonly artifacts: ReadonlyArray<EnvironmentArtifact>;
  readonly loaded: boolean;
  readonly error: string | null;
  readonly showBot: boolean;
  readonly bottomInset: number;
  readonly header?: ReactElement;
}) {
  const navigation = useNavigation();
  const projects = useProjects();
  const botNames = new Map(
    projects.map((project) => [scopedProjectKey(project.environmentId, project.id), project.title]),
  );
  const [measuredWidth, setWidth] = useState(0);
  // A workspace pane knows its width in the render that resizes it; measuring lags a frame.
  const width = useWorkspaceSettledContentWidth() ?? measuredWidth;
  const columns = Math.max(2, Math.floor((width - PADDING) / MIN_CARD_WIDTH));

  const open = (item: EnvironmentArtifact) =>
    navigation.dispatch(
      StackActions.push("Artifact", {
        environmentId: String(item.environmentId),
        projectId: String(item.artifact.projectId),
        artifactId: String(item.artifact.id),
      }),
    );

  return (
    <LegendList
      key={columns}
      renderScrollComponent={Platform.OS === "ios" ? NativeScrollView : undefined}
      data={props.artifacts}
      numColumns={columns}
      keyExtractor={(item) => `${item.environmentId}:${item.artifact.id}`}
      renderItem={({ item }) => (
        <ArtifactCard
          item={item}
          botName={
            props.showBot
              ? (botNames.get(scopedProjectKey(item.environmentId, item.artifact.projectId)) ??
                "Unknown bot")
              : null
          }
          onOpen={open}
        />
      )}
      estimatedItemSize={200}
      recycleItems
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{
        paddingHorizontal: PADDING / 2,
        paddingTop: 8,
        paddingBottom: props.bottomInset,
      }}
      style={{ flex: 1 }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      ListHeaderComponent={props.header}
      ListEmptyComponent={
        props.error !== null ? (
          <EmptyState title="Artifacts unavailable" detail={props.error} variant="plain" />
        ) : props.loaded ? (
          <EmptyState
            title="No artifacts yet"
            detail="Pages a bot saves, or that you save from a conversation, show up here."
            variant="plain"
          />
        ) : null
      }
    />
  );
}

export function ArtifactCard(props: {
  readonly item: EnvironmentArtifact;
  readonly botName: string | null;
  readonly onOpen: (item: EnvironmentArtifact) => void;
}) {
  const { artifact, environmentId } = props.item;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.botName ? `${artifact.title}, ${props.botName}` : artifact.title}
      className="gap-1.5 p-1.5 pb-3 active:opacity-70"
      onPress={() => props.onOpen(props.item)}
    >
      <ArtifactThumbnail
        environmentId={environmentId}
        thumbnails={artifact.versions.at(-1)?.thumbnails}
        className="rounded-xl border border-border/60"
      />
      <View className="gap-0.5 px-0.5">
        <Text numberOfLines={1} className="font-t3-medium text-[15px] text-foreground">
          {artifact.title}
        </Text>
        <Text numberOfLines={1} className="text-xs text-foreground-muted">
          {props.botName ? `${props.botName} · ` : ""}
          <RelativeTime timestamp={artifact.updatedAt} />
        </Text>
      </View>
    </Pressable>
  );
}
