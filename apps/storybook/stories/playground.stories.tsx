import {
  Avatar,
  Button,
  Chip,
  Field,
  Input,
  Segmented,
  type AvatarProps,
  type ButtonProps,
  type ChipProps,
  type FieldProps,
} from "@duna/ui/tideline";
import type { Meta, StoryObj } from "@storybook/react-vite";

/** The parts people reach for most, with their props to turn. */
export default { title: "Playground" } satisfies Meta;

export const ButtonPlayground: StoryObj<ButtonProps> = {
  name: "Button",
  args: { children: "Add player", variant: "primary", size: "md" },
  argTypes: {
    variant: {
      control: "select",
      options: ["primary", "secondary", "ghost", "danger", "light"],
    },
    size: { control: "inline-radio", options: ["sm", "md", "lg"] },
    loading: { control: "boolean" },
    disabled: { control: "boolean" },
  },
  render: (args) => <Button {...args} />,
};

export const ChipPlayground: StoryObj<ChipProps> = {
  name: "Chip",
  args: { children: "Confirmed", kind: "status", tone: "positive" },
  argTypes: {
    kind: {
      control: "select",
      options: ["status", "taxonomy", "identity", "metric"],
    },
    tone: {
      control: "select",
      options: [
        "neutral",
        "positive",
        "warning",
        "danger",
        "info",
        "attention",
        "live",
      ],
    },
  },
  render: (args) => <Chip {...args} />,
};

export const AvatarPlayground: StoryObj<AvatarProps> = {
  name: "Avatar",
  args: { name: "Mara Lewis", size: "lg", kind: "person" },
  argTypes: {
    size: { control: "inline-radio", options: ["xs", "sm", "md", "lg"] },
    kind: { control: "inline-radio", options: ["person", "club"] },
  },
  render: (args) => <Avatar {...args} />,
};

export const FieldPlayground: StoryObj<FieldProps> = {
  name: "Field",
  args: {
    label: "Club name",
    hint: "Shown on your club page.",
    info: "Players see this name when they search.",
    error: "",
    optional: false,
  },
  argTypes: { error: { control: "text" }, optional: { control: "boolean" } },
  render: (args) => (
    <div style={{ maxWidth: 380 }}>
      <Field {...args}>
        <Input placeholder="Demo Beach Club" />
      </Field>
    </div>
  ),
};

export const SegmentedPlayground: StoryObj<{ block: boolean }> = {
  name: "Segmented",
  args: { block: false },
  render: ({ block }) => (
    <Segmented
      aria-label="Lists"
      block={block}
      defaultValue="all"
      options={[
        { value: "all", label: "All players", count: 128 },
        { value: "watching", label: "Watching", count: 24 },
        { value: "offered", label: "Offered", count: 6 },
      ]}
    />
  ),
};
