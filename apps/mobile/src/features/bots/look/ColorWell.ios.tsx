import { ColorPicker, Host } from "@expo/ui/swift-ui";
import { labelsHidden } from "@expo/ui/swift-ui/modifiers";

/** The system colour well, for a coat the palette does not have. */
export function ColorWell(props: {
  readonly label: string;
  readonly value: string;
  readonly onPick: (color: string) => void;
}) {
  return (
    <Host matchContents>
      <ColorPicker
        label={`Custom ${props.label.toLowerCase()}`}
        selection={props.value}
        supportsOpacity={false}
        modifiers={[labelsHidden()]}
        onSelectionChange={(value) => {
          const color = value.toLowerCase();
          if (/^#[0-9a-f]{6}$/.test(color) && color !== props.value) props.onPick(color);
        }}
      />
    </Host>
  );
}
