import "@duna/ui/tideline/styles.css";
import "./fonts.css";

import { Tideline, Toaster } from "@duna/ui/tideline";
import type { Preview } from "@storybook/react-vite";

const surfaces = {
  hq: { zone: "hq" },
  "hq-dark": { zone: "hq", theme: "dark" },
  player: {},
  "player-dark": { theme: "dark" },
  live: { zone: "live" },
} as const;

const preview: Preview = {
  parameters: {
    layout: "fullscreen",
    options: {
      storySort: {
        order: [
          "Playground",
          "Foundations",
          "Core controls",
          "Data and lists",
          "Dates",
          "People",
          "*",
        ],
      },
    },
  },
  globalTypes: {
    surface: {
      description: "Where the component is shown",
      toolbar: {
        title: "Surface",
        icon: "paintbrush",
        dynamicTitle: true,
        items: [
          { value: "hq", title: "HQ" },
          { value: "hq-dark", title: "HQ, dark" },
          { value: "player", title: "Player" },
          { value: "player-dark", title: "Player, dark" },
          { value: "live", title: "Live" },
        ],
      },
    },
  },
  initialGlobals: { surface: "hq" },
  decorators: [
    (Story, { globals }) => {
      const surface =
        surfaces[globals.surface as keyof typeof surfaces] ?? surfaces.hq;
      return (
        <Tideline
          ground
          style={{ minHeight: "100vh", padding: 24 }}
          {...surface}
        >
          <Story />
          <Toaster />
        </Tideline>
      );
    },
  ],
};

export default preview;
