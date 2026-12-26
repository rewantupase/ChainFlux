import { copyFileSync } from "node:fs";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Puts the recorded API responses beside the static demo. */
function recordings(outDir: string): Plugin {
  return {
    name: "chainflux-recordings",
    apply: "build",
    writeBundle() {
      copyFileSync("demo-public/recordings.json", `${outDir}/recordings.json`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const demo = mode === "demo";
  return {
    base: demo ? "./" : "/",
    plugins: [react(), tailwindcss(), ...(demo ? [recordings("dist-demo")] : [])],
    build: demo
      ? {
          outDir: "dist-demo",
          rolldownOptions: {
            output: {
              entryFileNames: "assets/app.js",
              chunkFileNames: "assets/[name].js",
              assetFileNames: "assets/[name][extname]",
            },
          },
        }
      : {},
    server: { host: "127.0.0.1", port: 5173, strictPort: true },
  };
});
