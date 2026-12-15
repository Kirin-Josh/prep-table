// One self-contained file for Appwrite (no install step there).
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" },
});
