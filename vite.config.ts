import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Without the exclude, tests run from the main folder also run every worktree's copy under .claude/.
export default defineConfig({ plugins: [react()], test: { exclude: [...configDefaults.exclude, ".claude/**"] } });
