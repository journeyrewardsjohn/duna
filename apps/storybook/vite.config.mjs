import { defineConfig } from "vite";

// The gallery's files belong to HQ, whose tsconfig leaves JSX for Next to
// compile. Here Vite compiles it.
export default defineConfig({
  oxc: { jsx: { runtime: "automatic", importSource: "react" } },
  resolve: { dedupe: ["react", "react-dom"] },
});
