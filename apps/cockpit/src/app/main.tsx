import "@mantine/core/styles.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
import { MantineProvider } from "@mantine/core";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { cockpitVariables, theme } from "./theme";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cockpitVariables}
      defaultColorScheme="auto"
    >
      <App />
    </MantineProvider>,
  );
}
