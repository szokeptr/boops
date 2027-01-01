import type { ArtifactReference, EnvironmentId } from "@t3tools/contracts";
import { StackActions, useNavigation } from "@react-navigation/native";
import { Pressable } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { useArtifacts } from "../../state/artifacts";

/** The artifact a message was written from, over its words; opens it where it stands now. */
export function MessageArtifactLine(props: {
  readonly artifact: ArtifactReference;
  readonly environmentId: EnvironmentId;
  /** The bubble's ink, so the line reads on any bubble color. */
  readonly inkColor: string;
}) {
  const navigation = useNavigation();
  const { artifactId, title } = props.artifact;
  const projectId = useArtifacts(props.environmentId).artifacts.find(
    (candidate) => candidate.id === artifactId,
  )?.projectId;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`About ${title}. Open it`}
      disabled={projectId === undefined}
      hitSlop={8}
      onPress={() => {
        if (projectId === undefined) return;
        navigation.dispatch(
          StackActions.push("Artifact", {
            environmentId: String(props.environmentId),
            projectId: String(projectId),
            artifactId: String(artifactId),
          }),
        );
      }}
      // The words follow close under it, inside the bubble's own gap.
      className="-mb-1.5 flex-row items-center gap-1.5 self-start opacity-75 active:opacity-50"
    >
      <SymbolView name="doc.text" size={12} tintColor={props.inkColor} type="monochrome" />
      <Text
        numberOfLines={1}
        className="shrink text-[13px] leading-[17px]"
        style={{ color: props.inkColor }}
      >
        About: {title}
      </Text>
    </Pressable>
  );
}
