import { type CSSVariablesResolver, createTheme, type MantineColorsTuple } from "@mantine/core";

const violet: MantineColorsTuple = [
  "#f3efff",
  "#e4dbff",
  "#c9b6fd",
  "#ad8ffa",
  "#9b74f8",
  "#8b5cf6",
  "#7a45ef",
  "#6834d9",
  "#562ab4",
  "#44228f",
];

const paper = "#fff6e5";
const ground = "#f2f1ee";
const ink = "#121212";

export const theme = createTheme({
  primaryColor: "violet",
  primaryShade: { light: 7, dark: 4 },
  colors: { violet },
  black: ink,
  white: "#ffffff",
  fontFamily: '"Inter Variable", system-ui, -apple-system, "Segoe UI", sans-serif',
  fontFamilyMonospace: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  headings: {
    fontFamily: '"Bricolage Grotesque Variable", "Inter Variable", system-ui, sans-serif',
  },
  fontSizes: { xs: "11px", sm: "12.5px", md: "14px", lg: "15px", xl: "18px" },
  lineHeights: { xs: "1.4", sm: "1.45", md: "1.5", lg: "1.5", xl: "1.5" },
  spacing: { xs: "4px", sm: "8px", md: "12px", lg: "16px", xl: "24px" },
  defaultRadius: "md",
  radius: { xs: "4px", sm: "8px", md: "12px", lg: "16px", xl: "20px" },
});

export const cockpitVariables: CSSVariablesResolver = () => ({
  variables: {
    "--pt-display": '"Bricolage Grotesque Variable", "Inter Variable", system-ui, sans-serif',
  },
  light: {
    "--mantine-color-body": ground,
    "--mantine-color-text": ink,
    "--pt-ink": ink,
    "--pt-dim": "#55555e",
    "--pt-edge": ink,
    "--pt-shadow": ink,
    "--pt-line": "#e3e1dc",
    "--pt-ground": ground,
    "--pt-panel": "#ffffff",
    "--pt-card": "#f7f6f3",
    "--pt-mark": "#ffd60a",
    "--pt-syntax": "#6834d9",
    "--pt-soft": "#b85200",
    "--pt-pass": "#0b8a69",
    "--pt-fail": "#d61f69",
    "--pt-idle": "#8a8a94",
    "--pt-future": "#dcd9d2",
  },
  dark: {
    "--mantine-color-body": ink,
    "--mantine-color-text": paper,
    "--pt-ink": paper,
    "--pt-dim": "#b3ab9c",
    "--pt-edge": "#d9cfbb",
    "--pt-shadow": "#8b5cf6",
    "--pt-line": "#3a3631",
    "--pt-ground": ink,
    "--pt-panel": "#1c1b19",
    "--pt-card": "#262421",
    "--pt-mark": "#ffd60a",
    "--pt-syntax": "#b69cff",
    "--pt-soft": "#ff9a4d",
    "--pt-pass": "#1fd1a5",
    "--pt-fail": "#ff4d8d",
    "--pt-idle": "#6e6a63",
    "--pt-future": "#3a3631",
  },
});
