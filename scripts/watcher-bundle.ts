import path from "node:path"
import { build } from "vite"
import { WATCHER_PROGRAM } from "../watcher/config"

const REPO = path.resolve(import.meta.dirname, "..")

export async function bundleWatcher(outDir: string) {
  await build({
    root: REPO,
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "warn",
    resolve: { tsconfigPaths: true },
    ssr: { noExternal: true },
    build: {
      ssr: path.join(REPO, "watcher", "main.ts"),
      target: "node22",
      outDir,
      emptyOutDir: true,
      rolldownOptions: {
        output: { entryFileNames: WATCHER_PROGRAM, codeSplitting: false },
      },
    },
  })
  return path.join(outDir, WATCHER_PROGRAM)
}
