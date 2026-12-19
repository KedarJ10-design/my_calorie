import { spawnSync } from "node:child_process";
import path from "node:path";

const astroBin = path.resolve(process.cwd(), "node_modules/astro/astro.js");
const result = spawnSync(process.execPath, [astroBin, "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    DEPLOY_TARGET: "vercel",
    ASTRO_TELEMETRY_DISABLED: "1",
  },
});

if (result.error) {
  console.error("Vercel build failed to launch:", result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
