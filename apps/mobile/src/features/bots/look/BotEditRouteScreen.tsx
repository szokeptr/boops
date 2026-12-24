import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId, ProjectId, type ProjectAvatar } from "@t3tools/contracts";
import { useNavigation, usePreventRemove, type StaticScreenProps } from "@react-navigation/native";
import { useLayoutEffect, useRef, useState } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../../components/ui/AppBar";
import { AppTextInput } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { EmptyState } from "../../../components/ui/EmptyState";
import { ScreenContent } from "../../../components/ui/ScreenContent";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { useProject } from "../../../state/entities";
import { rememberFurStill } from "../../../state/furAvatars";
import { projectEnvironment } from "../../../state/projects";
import { useAtomCommand } from "../../../state/use-atom-command";
import { withNativeGlassHeaderItem } from "../../layout/native-glass-header-items";
import { BotLookOptions, BotLookStage, BotLookTabs, useBotLookEditor } from "./BotLookEditor";
import { botEdit, editableAvatar } from "./botLook";

type BotEditRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly projectId: string;
}>;

/** A bot's look and name, edited like a contact card: nothing is saved until Done. */
export function BotEditRouteScreen(props: BotEditRouteScreenProps) {
  const navigation = useNavigation();
  const project = useProject(
    scopeProjectRef(
      EnvironmentId.make(props.route.params.environmentId),
      ProjectId.make(props.route.params.projectId),
    ),
  );
  if (project !== null) return <BotEditor project={project} />;
  return (
    <View className="flex-1 bg-screen">
      <AppBar title="Edit" onBack={() => navigation.goBack()} />
      <ScreenContent surface="screen">
        <View className="flex-1 items-center justify-center">
          <EmptyState
            title="Bot not found"
            detail="It may have been removed, or its machine is offline."
            variant="plain"
          />
        </View>
      </ScreenContent>
    </View>
  );
}

function BotEditor(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const saved = { title: project.title, avatar: project.avatar ?? null };
  // Null until edited, so a change made elsewhere meanwhile still shows.
  const [name, setName] = useState<string | null>(null);
  const [picked, setPicked] = useState<ProjectAvatar | null>(null);
  const [saving, setSaving] = useState(false);
  const draft = {
    name: name ?? project.title,
    avatar: picked ?? editableAvatar(saved.avatar, project.title),
  };
  const editor = useBotLookEditor(draft.avatar, project.title, setPicked);
  const edit = botEdit(saved, draft);
  const update = useAtomCommand(projectEnvironment.update, {
    label: "bot edit",
    reportFailure: false,
  });

  const leaving = useRef(false);
  usePreventRemove(edit !== null || saving, ({ data }) => {
    if (leaving.current) {
      navigation.dispatch(data.action);
      return;
    }
    if (saving) return;
    Dialog.confirm({
      title: "Discard changes?",
      message: `${project.title} stays as it was.`,
      cancelText: "Keep editing",
      confirmText: "Discard",
      destructive: true,
      onConfirm: () => navigation.dispatch(data.action),
    });
  });

  const done = async () => {
    if (saving) return;
    if (edit === null) {
      navigation.goBack();
      return;
    }
    setSaving(true);
    const result = await update({
      environmentId: project.environmentId,
      input: { projectId: project.id, ...edit },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const error = squashAtomCommandFailure(result);
      Dialog.alert(
        `Could not save ${project.title}`,
        error instanceof Error ? error.message : "Try again in a moment.",
      );
      return;
    }
    if (editor.poster) rememberFurStill(editor.poster.key, editor.poster.uri);
    leaving.current = true;
    navigation.goBack();
  };

  // The native header keeps the button it was given, so the button reaches for the latest draft.
  const latestDone = useRef(done);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the native header's button the committed render's save
  useLayoutEffect(() => {
    latestDone.current = done;
  });

  // A short phone gives the choices more room than the bot.
  const stageHeight = Math.round(Math.min(260, height * 0.28));
  return (
    <View className="flex-1 bg-screen">
      <AppBar
        title=""
        {...(Platform.OS === "android"
          ? {
              onBack: () => navigation.goBack(),
              actions: [
                {
                  accessibilityLabel: "Done",
                  icon: "checkmark",
                  loading: saving,
                  onPress: () => void done(),
                },
              ],
            }
          : {
              optionsVersion: saving,
              options: {
                headerBackVisible: false,
                unstable_headerLeftItems: () => [
                  withNativeGlassHeaderItem({
                    type: "button",
                    label: "Cancel",
                    disabled: saving,
                    onPress: () => navigation.goBack(),
                  }),
                ],
                unstable_headerRightItems: () => [
                  withNativeGlassHeaderItem({
                    type: "button",
                    label: "Done",
                    variant: "done",
                    disabled: saving,
                    onPress: () => void latestDone.current(),
                  }),
                ],
              },
            })}
      />
      <ScreenContent surface="screen">
        <View
          className="flex-1 gap-4 px-5"
          // Inside a screen the safe area already covers the native bar.
          style={{ paddingTop: Platform.OS === "ios" ? insets.top + 4 : 8 }}
        >
          <BotLookStage
            editor={editor}
            name={project.title}
            height={stageHeight}
            disabled={saving}
          />
          <AppTextInput
            accessibilityLabel="Bot name"
            className="h-13 min-h-13 rounded-full px-5 py-0 text-center text-xl"
            value={draft.name}
            onChangeText={setName}
            maxLength={200}
            placeholder={project.title}
            returnKeyType="done"
            editable={!saving}
          />
          <BotLookTabs editor={editor} />
          <ScreenScrollView
            className="flex-1"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
          >
            <BotLookOptions editor={editor} disabled={saving} />
          </ScreenScrollView>
        </View>
      </ScreenContent>
    </View>
  );
}
