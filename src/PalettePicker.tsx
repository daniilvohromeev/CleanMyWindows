import { memo, useId } from "react";
import { tr } from "./i18n";
import { MonitorArt } from "./Scene";
import { palettes, themes, type Palette, type Scheme } from "./theme";

const choices = Object.keys(palettes) as Palette[];
const Swatch = memo(function Swatch({
  scheme,
  palette,
}: {
  scheme: Scheme;
  palette: Palette;
}) {
  return (
    <span
      className="themeSample"
      data-theme={scheme}
      data-palette={palette}
      aria-hidden="true"
    >
      <MonitorArt moving={false} miniature />
    </span>
  );
});

export function PalettePicker({
  value,
  choose,
}: {
  value: Record<Scheme, Palette>;
  choose: (scheme: Scheme, palette: Palette) => void;
}) {
  const id = useId();
  return (
    <div
      className="line palettePicker"
      data-keywords="тема оформления темы палитра цвет светлая темная theme palette colour color"
    >
      <div className="paletteNames" aria-hidden="true">
        {choices.map((key) => (
          <span key={key}>{palettes[key]}</span>
        ))}
      </div>
      {(["light", "dark"] as const).map((scheme) => {
        const mode =
          scheme === "light" ? tr("Светлая тема") : tr("Тёмная тема");
        return (
          <div
            className="paletteOptions"
            key={scheme}
            role="radiogroup"
            aria-label={mode}
          >
            <span className="paletteMode">{themes[scheme]}</span>
            {choices.map((key) => (
              <label key={key} title={mode + " — " + palettes[key]}>
                <input
                  type="radio"
                  name={id + scheme}
                  aria-label={palettes[key]}
                  value={key}
                  checked={value[scheme] === key}
                  onChange={() => choose(scheme, key)}
                />
                <Swatch scheme={scheme} palette={key} />
              </label>
            ))}
          </div>
        );
      })}
    </div>
  );
}
