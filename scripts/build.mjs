import { build } from "esbuild";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, "dist/pi-rust");
const common = { absWorkingDir: root, bundle: true, minify: true, target: "es2022" };

await mkdir(out, { recursive: true });
for (const file of ["orca-plugin.json", "LICENSE"]) {
  await copyFile(path.join(root, file), path.join(out, file));
}
const html = await readFile(path.join(root, "orca/panel.html"), "utf8");
await writeFile(path.join(out, "panel.html"), html);
const chatStyles = await readFile(path.join(root, "orca/chats.css"), "utf8");
await writeFile(path.join(out, "chats.html"), html.replace("</style>", chatStyles + "</style>").replace("<body>", '<body data-chats="true">'));

await build({
  ...common, entryPoints: ["orca/worker.js"], platform: "node", format: "esm",
  outfile: path.join(out, "worker.mjs"),
});
await build({
  ...common, entryPoints: ["orca/panel.jsx"], platform: "browser", format: "iife", jsx: "automatic",
  outfile: path.join(out, "panel.js"),
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "window" },
  resolveExtensions: [".web.tsx", ".web.ts", ".tsx", ".jsx", ".ts", ".web.js", ".js", ".mjs", ".json"],
  alias: { "react-native": "react-native-web" },
});
await copyFile(path.join(root, "orca/pi-session.js"), path.join(out, "pi-session.js"));
