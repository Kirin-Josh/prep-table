// One self-contained file for Appwrite (no install step there). `--try` builds the local test command instead.
import { build } from "esbuild";

const local = process.argv.includes("--try");
await build({
  entryPoints: [local ? "src/try.ts" : "src/main.ts"],
  outfile: local ? "dist-try/try.mjs" : "dist/main.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  loader: { ".md": "text" },
  banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" },
});
