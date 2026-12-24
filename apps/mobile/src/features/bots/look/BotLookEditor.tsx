import type { FurLook, ProjectAvatar } from "@t3tools/contracts";
import {
  FUR_CELLS,
  FUR_PALETTE,
  furBakeKey,
  furLookFor,
  furSpec,
  randomFurLook,
} from "@t3tools/shared/furAvatar";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { useState } from "react";
import { PixelRatio, Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import { cn } from "../../../lib/cn";
import { BotAvatarSlot } from "../BotAvatarSlot";
import { ColorWell } from "./ColorWell";
import { FurStage } from "./FurStage";
import { type LookOption, type LookPart, lookOptions } from "./botLook";
import type { FurStill } from "./furStageDocument";

const TILE_IMAGE_SIZE = 76;
const SWATCH_SIZE = 44;
const POSTER_KEY = "poster:";

const TABS = [
  { value: "shape", label: "Shape" },
  { value: "face", label: "Eyes" },
  { value: "extra", label: "Extras" },
  { value: "color", label: "Color" },
] as const;
type LookTab = (typeof TABS)[number]["value"];

const pickHaptic = () => void Haptics.selectionAsync();

export interface BotLookEditorState {
  readonly avatar: ProjectAvatar;
  readonly look: FurLook;
  readonly tab: LookTab;
  readonly setTab: (tab: LookTab) => void;
  readonly hops: number;
  /** Each option's latest still by slot; an outdated one shows until its successor lands. */
  readonly tiles: Readonly<Record<string, string>>;
  /** The whole bot as last drawn here, for the moment after saving. */
  readonly poster: { readonly key: string; readonly uri: string } | null;
  readonly keepStill: (key: string, uri: string) => void;
  readonly pick: (look: FurLook, hop?: boolean) => void;
}

/** One bot's look being edited: the stage shows it and the picker changes it. */
export function useBotLookEditor(
  avatar: ProjectAvatar,
  name: string,
  onChange: (avatar: ProjectAvatar) => void,
): BotLookEditorState {
  const [tab, setTab] = useState<LookTab>("shape");
  const [hops, setHops] = useState(0);
  const [tiles, setTiles] = useState<BotLookEditorState["tiles"]>({});
  const [poster, setPoster] = useState<BotLookEditorState["poster"]>(null);
  const look = furLookFor(avatar, name);
  return {
    avatar,
    look,
    tab,
    setTab,
    hops,
    tiles,
    poster,
    keepStill: (key, uri) => {
      if (key.startsWith(POSTER_KEY)) {
        setPoster({ key: key.slice(POSTER_KEY.length), uri });
        return;
      }
      const option =
        tab === "color"
          ? undefined
          : lookOptions(tab, look).find((entry) => entry.stillKey === key);
      if (option) setTiles((current) => ({ ...current, [option.slot]: uri }));
    },
    pick: (next, hop = true) => {
      onChange({ ...avatar, fur: next });
      if (hop) {
        pickHaptic();
        setHops((count) => count + 1);
      }
    },
  };
}

/** The bot itself, live and turning under the finger, with a shuffle beside it. */
export function BotLookStage(props: {
  readonly editor: BotLookEditorState;
  readonly name: string;
  readonly height: number;
  readonly disabled?: boolean;
}) {
  const { editor, height } = props;
  const { look, tab } = editor;
  const lookKey = furBakeKey(look);
  const tileStills =
    tab === "color"
      ? []
      : lookOptions(tab, look).map((option): FurStill => ({
          key: option.stillKey,
          spec: furSpec(option.pictured),
          size: Math.round(TILE_IMAGE_SIZE * PixelRatio.get()),
          closeUp: tab === "face",
        }));
  return (
    <View style={{ height }} pointerEvents={props.disabled ? "none" : "auto"}>
      <View className="absolute inset-0 items-center justify-center" pointerEvents="none">
        <View
          className="rounded-full"
          style={{ width: height, height, backgroundColor: look.coat, opacity: 0.14 }}
        />
      </View>
      <FurStage
        look={look}
        hops={editor.hops}
        height={height}
        stills={[
          ...tileStills,
          { key: `${POSTER_KEY}${lookKey}`, spec: furSpec(look), size: FUR_CELLS.large },
        ]}
        onStill={editor.keepStill}
        onPoke={() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft)}
        fallback={
          <BotAvatarSlot
            avatar={editor.avatar}
            name={props.name}
            status="idle"
            size={height}
            animate={false}
          />
        }
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Shuffle look"
        disabled={props.disabled}
        hitSlop={6}
        onPress={() => editor.pick(randomFurLook())}
        className="absolute right-0 bottom-0 h-11 w-11 items-center justify-center rounded-full border border-border bg-grouped-card active:opacity-70"
      >
        <SymbolView
          name={{ ios: "dice", android: "auto_awesome" }}
          size={19}
          tintColorClassName="accent-icon"
          type="monochrome"
        />
      </Pressable>
    </View>
  );
}

function LookTile(props: {
  readonly option: LookOption;
  readonly image: string | null;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const { option, selected } = props;
  return (
    <View className="w-1/3 p-1.5">
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel={option.label}
        accessibilityState={{ checked: selected, disabled: props.disabled }}
        disabled={props.disabled}
        onPress={props.onPress}
        className={cn(
          "items-center gap-1 rounded-[22px] border-2 bg-grouped-card px-2 pt-2.5 pb-2 active:opacity-70",
          selected ? "border-primary" : "border-transparent",
        )}
      >
        <View
          className="overflow-hidden rounded-2xl"
          style={{ width: TILE_IMAGE_SIZE, height: TILE_IMAGE_SIZE }}
        >
          {props.image === null ? null : (
            <Image
              source={{ uri: props.image }}
              style={{ width: TILE_IMAGE_SIZE, height: TILE_IMAGE_SIZE }}
            />
          )}
        </View>
        <Text
          className={cn(
            "text-[13px]",
            selected ? "font-t3-medium text-foreground" : "text-foreground-muted",
          )}
          numberOfLines={1}
        >
          {option.label}
        </Text>
      </Pressable>
    </View>
  );
}

function Swatches(props: {
  readonly title: string;
  readonly value: string;
  readonly disabled: boolean;
  readonly onPick: (color: string, hop?: boolean) => void;
}) {
  const { title, value } = props;
  const custom = !FUR_PALETTE.some((color) => color === value);
  return (
    <View className="gap-2.5">
      <View className="min-h-8 flex-row items-center justify-between px-1.5">
        <Text className="text-[15px] font-t3-medium text-foreground">{title}</Text>
        <View
          className="flex-row items-center gap-2"
          pointerEvents={props.disabled ? "none" : "auto"}
        >
          {custom ? <Text className="text-[13px] text-foreground-muted">Custom</Text> : null}
          <ColorWell label={title} value={value} onPick={(color) => props.onPick(color, false)} />
        </View>
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={title}
        className="flex-row flex-wrap"
      >
        {FUR_PALETTE.map((color, index) => {
          const selected = value === color;
          return (
            <View key={color} className="w-1/5 items-center py-1.5">
              <Pressable
                accessibilityRole="radio"
                accessibilityLabel={`${title} ${index + 1}`}
                accessibilityState={{ checked: selected, disabled: props.disabled }}
                disabled={props.disabled}
                onPress={() => props.onPick(color)}
                hitSlop={4}
                className={cn(
                  "items-center justify-center rounded-full border-[2.5px] active:opacity-70",
                  selected ? "border-primary" : "border-transparent",
                )}
                style={{ width: SWATCH_SIZE + 10, height: SWATCH_SIZE + 10 }}
              >
                <View
                  className="rounded-full border border-border"
                  style={{ width: SWATCH_SIZE, height: SWATCH_SIZE, backgroundColor: color }}
                />
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function BotLookTabs(props: { readonly editor: BotLookEditorState }) {
  return (
    <SegmentedControl
      role="tab"
      options={TABS}
      selected={props.editor.tab}
      onSelect={props.editor.setTab}
    />
  );
}

/** The open tab's choices, each pictured on this very bot. */
export function BotLookOptions(props: {
  readonly editor: BotLookEditorState;
  readonly disabled?: boolean;
}) {
  const { look, pick, tab, tiles } = props.editor;
  const disabled = props.disabled ?? false;
  if (tab === "color") {
    return (
      <View className="gap-5">
        <Swatches
          title="Coat"
          value={look.coat}
          disabled={disabled}
          onPick={(coat, hop) => pick({ ...look, coat }, hop)}
        />
        <Swatches
          title="Eyes and feet"
          value={look.accent}
          disabled={disabled}
          onPick={(accent, hop) => pick({ ...look, accent }, hop)}
        />
      </View>
    );
  }
  const part: LookPart = tab;
  return (
    <View accessibilityRole="radiogroup" className="-mx-1.5 flex-row flex-wrap">
      {lookOptions(part, look).map((option) => (
        <LookTile
          key={option.slot}
          option={option}
          image={tiles[option.slot] ?? null}
          selected={option.look[part] === look[part]}
          disabled={disabled}
          onPress={() => pick(option.look)}
        />
      ))}
    </View>
  );
}
