import { sharedMediaLabel } from "@t3tools/client-runtime/state/shared-content";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { StackActions, useNavigation } from "@react-navigation/native";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { useSharedContentSummary } from "../../state/sharedContent";
import { ListRow, ListSection } from "../projects/AddProjectScreen";
import { isSharedMedia } from "./sharedMedia";
import { SharedMediaThumbnail } from "./SharedMediaThumbnail";
import { SharedMediaViewer } from "./SharedMediaViewer";
import { useShowSharedMessage } from "./useShowSharedMessage";

const SHELF_SIZE = 4;
const SHELF_GAP = 6;

/** A profile's way to everything shared with the bot, with the latest photos in view. */
export function BotProfileShared(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly botName: string;
  readonly artifactCount: number;
}) {
  const { environmentId, projectId } = props;
  const navigation = useNavigation();
  const summary = useSharedContentSummary(environmentId, projectId);
  const showMessage = useShowSharedMessage(environmentId);
  const [openMediaId, setOpenMediaId] = useState<string | null>(null);
  const media = summary?.recentMedia.filter(isSharedMedia) ?? [];
  const total =
    summary === null
      ? null
      : summary.counts.media + summary.counts.file + summary.counts.link + props.artifactCount;
  const openAll = () =>
    navigation.dispatch(
      StackActions.push("BotShared", {
        environmentId: String(environmentId),
        projectId: String(projectId),
      }),
    );
  return (
    <ListSection>
      <ListRow
        title="Shared"
        titleWeight="regular"
        subtitle={total === 0 ? "Photos, files, links and artifacts" : null}
        icon={
          <SymbolView
            name="photo"
            size={Platform.OS === "android" ? 24 : 17}
            tintColorClassName="accent-icon"
          />
        }
        isFirst
        right={
          <View className="flex-row items-center gap-2">
            {total === null || total === 0 ? null : (
              <Text className="text-[15px] tabular-nums text-foreground-muted">{total}</Text>
            )}
            <SymbolView
              name="chevron.right"
              size={13}
              tintColorClassName="accent-chevron"
              type="monochrome"
            />
          </View>
        }
        onPress={openAll}
      />
      {media.length === 0 ? null : (
        <View className="flex-row px-3.5 pb-3.5" style={{ gap: SHELF_GAP }}>
          {Array.from({ length: SHELF_SIZE }, (_, index) => {
            const item = media[index];
            // Fewer than a full shelf keep the size they will have in one.
            if (item === undefined) return <View key={index} className="aspect-square flex-1" />;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="imagebutton"
                accessibilityLabel={sharedMediaLabel(item, props.botName)}
                onPress={() => setOpenMediaId(item.id)}
                className="aspect-square flex-1 overflow-hidden rounded-xl active:opacity-75"
                style={{ borderCurve: "continuous" }}
              >
                <SharedMediaThumbnail environmentId={environmentId} item={item} />
              </Pressable>
            );
          })}
        </View>
      )}
      {openMediaId === null ? null : (
        <SharedMediaViewer
          environmentId={environmentId}
          projectId={projectId}
          botName={props.botName}
          items={media}
          initialId={openMediaId}
          onShowInConversation={(item) => {
            setOpenMediaId(null);
            showMessage(item);
          }}
          onClose={() => setOpenMediaId(null)}
        />
      )}
    </ListSection>
  );
}
