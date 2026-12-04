import { useEffect, useLayoutEffect, useState } from "react";
import { readPreference, savePreference } from "./preferences";

export const themes = [
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "sand", label: "Sand" },
  { id: "lavender", label: "Lavender" },
  { id: "forest", label: "Forest" },
  { id: "ocean", label: "Ocean" },
  { id: "midnight", label: "Midnight" },
] as const;

export type Theme = (typeof themes)[number]["id"];
const defaultTheme: Theme = "dark";

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = readPreference<unknown>("theme", defaultTheme);
    return themes.find(({ id }) => id === saved)?.id ?? defaultTheme;
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => savePreference("theme", theme), [theme]);

  return {
    theme,
    setTheme,
    dark: ["dark", "forest", "ocean", "midnight"].includes(theme),
  };
}
