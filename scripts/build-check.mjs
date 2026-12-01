#!/usr/bin/env node
/**
 * Production build check that is safe to run while `npm run dev` is running.
 * Builds into `.next-check` (not `.next`) so the dev server's manifests/types are not clobbered,
 * and restores tsconfig.json afterwards (Next adds the custom dist dir's types to `include`).
 *
 * Usage: npm run build:check
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const DIST = '.next-check';
const tsconfigBefore = readFileSync('tsconfig.json', 'utf8');

const result = spawnSync('npm', ['run', 'build'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, NEXT_DIST_DIR: DIST },
});

try {
  if (readFileSync('tsconfig.json', 'utf8') !== tsconfigBefore) {
    writeFileSync('tsconfig.json', tsconfigBefore);
    console.log('[build-check] restored tsconfig.json');
  }
} catch {
  // best effort
}
if (process.argv.includes('--clean')) rmSync(DIST, { recursive: true, force: true });

if (result.status === 0) {
  console.log('\n[build-check] BUILD OK');
  process.exit(0);
}
console.error('\n[build-check] BUILD FAILED (exit ' + result.status + ')');
process.exit(result.status || 1);
