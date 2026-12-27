// Runs Vitest from "C:\" even when VS Code opened the project as "c:\". With the lower case
// spelling, Vitest loads itself twice on Windows and finds no tests.
import { spawnSync } from "node:child_process";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const { status } = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(status ?? 1);
