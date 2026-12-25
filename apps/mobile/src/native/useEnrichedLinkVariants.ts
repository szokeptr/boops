import { useMemo } from "react";
import { Image, useWindowDimensions } from "react-native";
import type { LinkPillContent, MarkdownStyle } from "react-native-enriched-markdown";
import type { ComposerContextRecord } from "@t3tools/contracts";
import { contextChipAccent, contextChipPresentation } from "../lib/composerChipPresentation";
import { CONTEXT_CHIP_ICON_SOURCES } from "../lib/contextChipIcons.generated";
import { contextChipIconSource } from "../lib/contextChipIconSource";
import { markdownFileIconSource } from "../lib/markdownFileIcons";
import { markdownLinkIcon } from "../lib/markdownLinkIcons";
import { useUniwindTheme } from "../lib/useUniwindTheme";
import { resolveMarkdownFileIcon, resolveMarkdownLinkPresentation } from "../lib/markdownLinks";
import type {
  MarkdownLinkCustomization,
  SelectableMarkdownTextProps,
} from "./SelectableMarkdownText.types";
import {
  enrichedContextLinkPresentation,
  enrichedLinkVariantPattern,
  enrichedSkillDisplayName,
  enrichedSkillReference,
  enrichedThreadLinkPresentation,
} from "../lib/enrichedLinkPresentation";

function chipCustomization(
  chip: ReturnType<typeof enrichedContextLinkPresentation>,
): MarkdownLinkCustomization | undefined {
  if (!chip) return undefined;
  return {
    label: chip.label,
    icon: contextChipIconSource(chip.icon),
    chip: { accent: chip.accent, tintsIcon: chip.icon.kind === "chip" },
  };
}

export function enrichedContextLinkCustomization(
  href: string,
  records?: ReadonlyArray<ComposerContextRecord>,
) {
  return chipCustomization(enrichedContextLinkPresentation(href, records));
}

export function enrichedThreadLinkCustomization(href: string) {
  return chipCustomization(enrichedThreadLinkPresentation(href));
}

export function withChipIcon(
  customization: MarkdownLinkCustomization | undefined,
  iconUri: string | undefined,
): MarkdownLinkCustomization | undefined {
  return iconUri && customization?.chip
    ? {
        ...customization,
        icon: { uri: iconUri },
        chip: { ...customization.chip, tintsIcon: false },
      }
    : customization;
}

function presentation(
  url: string,
  props: Pick<SelectableMarkdownTextProps, "linkCustomization" | "skills" | "textStyle">,
  bareLabel: string | undefined,
): MarkdownLinkCustomization | undefined {
  const custom = props.linkCustomization?.(url);
  if (custom) return custom;
  const context = enrichedContextLinkCustomization(url);
  if (context) return context;
  const skill = enrichedSkillReference(url, props.skills);
  if (skill)
    return {
      label: enrichedSkillDisplayName(skill),
      icon: CONTEXT_CHIP_ICON_SOURCES.skill,
      chip: { accent: contextChipPresentation("skill").accent, tintsIcon: true },
    };
  const link = resolveMarkdownLinkPresentation(url);
  // Files read in the link color like web links; the icon tells them apart.
  if (link.kind === "file")
    return {
      label: link.label,
      icon: markdownFileIconSource(link.icon),
      color: props.textStyle.linkColor,
    };
  if (link.kind !== "external") return undefined;
  const icon = markdownLinkIcon(link.host);
  if (!icon && bareLabel === undefined) return undefined;
  return {
    color: props.textStyle.linkColor,
    ...(bareLabel === undefined ? {} : { label: bareLabel }),
    ...(icon
      ? { icon: icon.source, ...(icon.tints ? { iconTintColor: props.textStyle.linkColor } : {}) }
      : {}),
  };
}

/** The system font's ascent and descent together, per point of size. */
const LINE_BOX_RATIO = 1.1934;

/**
 * A label is drawn from the top of a box rounded up to whole points, which lifts it off the
 * baseline of the words around it. Padding out the rounding puts it back.
 */
function baselinePadding(fontSize: number): number {
  const box = fontSize * LINE_BOX_RATIO;
  return Math.max(0, (Math.ceil(box) - box) / 2 - 0.01);
}

/** In a bubble with one ink, only an underline tells a link from the words around it. */
export function linksNeedUnderline(style: SelectableMarkdownTextProps["textStyle"]): boolean {
  return style.linkColor === style.color;
}

export function useEnrichedLinkVariants(
  urls: ReadonlyArray<string>,
  props: SelectableMarkdownTextProps,
  fileHrefs: ReadonlySet<string>,
  bareLabels: ReadonlyMap<string, string>,
) {
  const { linkCustomization, skills, textStyle, fileEmbedLabel } = props;
  const theme = useUniwindTheme();
  const { fontScale } = useWindowDimensions();
  const linkPadding = baselinePadding(textStyle.fontSize * fontScale);
  const links = useMemo(() => {
    const byUrl = new Map<string, MarkdownLinkCustomization>();
    for (const url of urls) {
      if (byUrl.has(url)) continue;
      const label = fileHrefs.has(url) ? fileEmbedLabel?.(url, false) : null;
      const value = label
        ? {
            label,
            color: textStyle.linkColor,
            icon: markdownFileIconSource(resolveMarkdownFileIcon(label)),
          }
        : presentation(url, { linkCustomization, skills, textStyle }, bareLabels.get(url));
      if (value) byUrl.set(url, value);
    }
    return byUrl;
  }, [urls, linkCustomization, skills, textStyle, fileHrefs, fileEmbedLabel, bareLabels]);
  const chipForegrounds = useMemo(
    () =>
      new Map(
        [...links].map(([url, link]) => [
          url,
          link.chip
            ? (contextChipAccent(link.chip.accent, theme, textStyle.color) ?? textStyle.color)
            : undefined,
        ]),
      ),
    [links, textStyle, theme],
  );
  const linkVariants = useMemo<MarkdownStyle["linkVariants"]>(
    () =>
      Object.fromEntries(
        [...links].map(([url, link]) => {
          const chipForeground = chipForegrounds.get(url);
          return [
            enrichedLinkVariantPattern(url),
            {
              pill: {
                borderColor: "transparent",
                borderWidth: 0,
                borderRadius: 6,
                // Only a chip is set apart; a link lines up with the text around it.
                paddingHorizontal: link.chip ? 5 : 0,
                paddingVertical: link.chip ? 2 : linkPadding,
              },
              fontFamily: textStyle.fontFamily,
              color: chipForeground ?? link.color ?? textStyle.fileTextColor,
              underline: !link.chip && linksNeedUnderline(textStyle),
              backgroundColor: "transparent",
            },
          ];
        }),
      ),
    [chipForegrounds, linkPadding, links, textStyle],
  );
  const linkPillContent = useMemo<Record<string, LinkPillContent>>(
    () =>
      Object.fromEntries(
        [...links].map(([url, link]) => [
          url,
          {
            label: link.label,
            iconUri: link.icon ? Image.resolveAssetSource(link.icon)?.uri : undefined,
            iconTintColor: link.chip?.tintsIcon ? chipForegrounds.get(url) : link.iconTintColor,
          },
        ]),
      ),
    [chipForegrounds, links],
  );
  return { linkVariants, linkPillContent };
}
