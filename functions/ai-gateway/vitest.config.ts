import { defineConfig } from "vitest/config";

export default defineConfig({
  // Prompt files are plain text, as in build.mjs.
  plugins: [{ name: "md-text", transform: (code, id) => (id.endsWith(".md") ? { code: `export default ${JSON.stringify(code)}`, map: null } : null) }],
});
