import { addons } from "storybook/manager-api";
import { create } from "storybook/theming";

addons.setConfig({
  theme: create({
    base: "light",
    brandTitle: "Tideline · Duna Design System",
    brandTarget: "_self",
    colorPrimary: "#0e1a22",
    colorSecondary: "#2a5282",
    appBg: "#f5f6f7",
    appBorderRadius: 16,
    inputBorderRadius: 14,
  }),
});
