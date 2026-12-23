import { sharedRowText } from "@t3tools/client-runtime/state/shared-content";
import { faviconUrlForOrigin } from "@t3tools/shared/favicon";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { PierreEntryIcon } from "../../components/PierreEntryIcon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import type { MenuProps } from "../../components/ui/Menu.types";
import { cn } from "../../lib/cn";
import { sharedDay, type SharedRowItem } from "./sharedMedia";

export interface SharedItemAction {
  readonly id: string;
  readonly title: string;
  readonly image: string;
  readonly run: () => void;
}

/** What a touch and hold on a shared item offers. */
export function SharedItemMenu(props: {
  readonly actions: ReadonlyArray<SharedItemAction>;
  readonly children: MenuProps["children"];
}) {
  return (
    <Menu
      shouldOpenOnLongPress
      actions={props.actions.map(({ id, title, image }) => ({ id, title, image }))}
      onPressAction={({ nativeEvent }) =>
        props.actions.find(({ id }) => id === nativeEvent.event)?.run()
      }
    >
      {props.children}
    </Menu>
  );
}

/** A shared file or link: tap to open it, or go to the message it came from. */
export function SharedContentRow(props: {
  readonly item: SharedRowItem;
  readonly botName: string;
  readonly actions: ReadonlyArray<SharedItemAction>;
  readonly onOpen: () => void;
  readonly onShowInConversation: () => void;
}) {
  const { item } = props;
  const { body } = item;
  const { title, detail } = sharedRowText(item, props.botName);
  return (
    <View className="flex-row items-center">
      <View className="min-w-0 flex-1">
        <SharedItemMenu actions={props.actions}>
          <Pressable
            accessibilityRole={body.kind === "link" ? "link" : "button"}
            accessibilityLabel={`${title}, ${detail}, ${sharedDay(item.sharedAt)}`}
            onPress={props.onOpen}
            className="min-h-[60px] flex-row items-center gap-3 py-2 pl-4 active:opacity-60"
          >
            {body.kind === "link" ? (
              <LinkIcon url={body.url} />
            ) : (
              <View className={ICON_TILE_CLASS} style={{ borderCurve: "continuous" }}>
                <PierreEntryIcon path={body.name} kind="file" size={22} />
              </View>
            )}
            <View className="min-w-0 flex-1 gap-0.5">
              <Text
                numberOfLines={body.kind === "link" ? 2 : 1}
                ellipsizeMode={body.kind === "link" ? "tail" : "middle"}
                className="font-t3-medium text-[16px] leading-5 text-foreground"
              >
                {title}
              </Text>
              {/* A long address gives way; the date stays. */}
              <View className="flex-row">
                <Text
                  numberOfLines={1}
                  className="shrink text-[13px] leading-[17px] tabular-nums text-foreground-muted"
                >
                  {detail}
                </Text>
                <Text className="text-[13px] leading-[17px] tabular-nums text-foreground-muted">
                  {` · ${sharedDay(item.sharedAt)}`}
                </Text>
              </View>
            </View>
          </Pressable>
        </SharedItemMenu>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Show ${title} in conversation`}
        onPress={props.onShowInConversation}
        className="size-12 items-center justify-center active:opacity-50"
      >
        <SymbolView
          name="bubble.left"
          size={17}
          tintColorClassName="accent-icon-subtle"
          type="monochrome"
        />
      </Pressable>
    </View>
  );
}

const ICON_TILE_CLASS = "size-11 items-center justify-center rounded-[10px] bg-subtle";

const hostsWithoutIcon = new Set<string>();

function LinkIcon(props: { readonly url: string }) {
  const { host } = new URL(props.url);
  const [failedHost, setFailedHost] = useState<string | null>(null);
  const uri =
    failedHost === host || hostsWithoutIcon.has(host) ? null : faviconUrlForOrigin(props.url);
  if (uri === null) {
    return (
      <View className={ICON_TILE_CLASS} style={{ borderCurve: "continuous" }}>
        <SymbolView
          name="globe"
          size={20}
          tintColorClassName="accent-icon-subtle"
          type="monochrome"
        />
      </View>
    );
  }
  return (
    // Sites draw their icons for a white tab, so a dark one would vanish on a dark tile.
    <View
      className={cn(ICON_TILE_CLASS, "border border-border-subtle")}
      style={{ borderCurve: "continuous", backgroundColor: "#ffffff" }}
    >
      <Image
        source={{ uri }}
        recyclingKey={host}
        cachePolicy="memory-disk"
        contentFit="contain"
        accessible={false}
        onError={() => {
          hostsWithoutIcon.add(host);
          setFailedHost(host);
        }}
        style={{ width: 24, height: 24, borderRadius: 4 }}
      />
    </View>
  );
}
