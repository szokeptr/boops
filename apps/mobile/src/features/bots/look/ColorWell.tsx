/** Only iOS has a system colour picker to open; elsewhere the palette is the choice. */
export function ColorWell(_props: {
  readonly label: string;
  readonly value: string;
  readonly onPick: (color: string) => void;
}) {
  return null;
}
