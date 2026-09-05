import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
function copyAssets(relative) {
  for (const entry of readdirSync(path.join(root, "src", relative), { withFileTypes: true })) {
    const file = path.join(relative, entry.name);
    if (entry.isDirectory()) copyAssets(file);
    else if (/\.(css|sql)$/.test(entry.name)) {
      const destination = path.join(root, "dist", "src", file);
      mkdirSync(path.dirname(destination), { recursive: true });
      copyFileSync(path.join(root, "src", file), destination);
    }
  }
}
copyAssets("");
