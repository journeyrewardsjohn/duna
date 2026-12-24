# Tideline Storybook

Every component of the Duna Design System, from `@duna/ui/tideline`.

```bash
pnpm --filter @duna/storybook dev               # http://localhost:6006
pnpm --filter @duna/storybook build-storybook   # static site in apps/storybook/dist
```

- The stories are generated from the HQ gallery's examples
  (`apps/hq/app/(next)/tideline/sections`), so the two always show the same
  components. To add a component, add its section there. Never edit
  `stories/generated`.
- `stories/playground.stories.tsx` is written by hand: the common parts with
  their props to turn.
- The Surface menu in the toolbar shows a component on HQ, Player or Live, in
  light or dark.
- The Accessibility tab checks the story on screen.
- It is not deployed anywhere yet.
