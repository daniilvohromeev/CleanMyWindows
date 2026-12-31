import { memo, useId } from "react";
import { tr } from "./i18n";
import { MonitorArt } from "./Scene";
import { palettes, type Palette } from "./theme";

const choices = Object.keys(palettes) as Palette[];

// Both halves share the exact same bounds so the monitor, stand and
// reflection stay aligned at fractional Windows display scales.
const Swatch = memo(function Swatch({ palette }: { palette: Palette }) {
  return (
    <span className="themePair" aria-hidden="true">
      {(["light", "dark"] as const).map((scheme) => (
        <span
          key={scheme}
          className="themeSample"
          data-theme={scheme}
          data-palette={palette}
        >
          <MonitorArt moving={false} miniature />
        </span>
      ))}
    </span>
  );
});

export function PalettePicker({
  value,
  choose,
}: {
  value: Palette;
  choose: (palette: Palette) => void;
}) {
  const name = useId();
  return (
    <div
      className="line palettePicker"
      data-keywords="тема оформления темы палитра цвет светлая темная theme palette colour color light dark"
      role="radiogroup"
      aria-label={tr("Цветовая тема")}
    >
      {choices.map((key) => (
        <label key={key}>
          <input
            type="radio"
            name={name}
            value={key}
            checked={value === key}
            onChange={() => choose(key)}
          />
          <Swatch palette={key} />
          <span className="themeName">{palettes[key]}</span>
        </label>
      ))}
    </div>
  );
}
