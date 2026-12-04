import { useId } from "react";
import { Check } from "lucide-react";
import { themes, type Theme } from "../../utils/theme";

export function ThemePicker({
  theme,
  onSelect,
}: {
  theme: Theme;
  onSelect(theme: Theme): void;
}) {
  const group = useId();
  return (
    <fieldset className="theme-picker">
      <legend className="sr-only">Color theme</legend>
      <div className="theme-grid">
        {themes.map(({ id, label }) => (
          <label className="theme-option" key={id}>
            <input
              type="radio"
              name={group}
              checked={theme === id}
              onChange={() => onSelect(id)}
            />
            <span
              className="theme-swatch"
              data-theme={id}
              aria-hidden="true"
            >
              <span className="theme-swatch-nav">
                <span />
                <i />
                <i />
              </span>
              <span className="theme-swatch-work">
                <i />
                <span>
                  <i />
                  <i />
                  <i />
                </span>
              </span>
            </span>
            <span className="theme-caption">
              {label}
              {theme === id && <Check size={16} aria-hidden="true" />}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
