// Removes stale build output before `next build` so local builds match a clean server build.
// Honors NEXT_DIST_DIR so `npm run build:check` only clears its own folder (never a running dev server's .next).
import { rmSync } from 'node:fs';

const dir = process.env.NEXT_DIST_DIR || '.next';
rmSync(dir, { recursive: true, force: true });
console.log(`[prebuild] cleared ${dir}`);
