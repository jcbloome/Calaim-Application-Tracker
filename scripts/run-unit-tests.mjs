#!/usr/bin/env node
// Runs every src/**/*.test.ts file with tsx and fails if any test file fails.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();

const findTests = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : findTests(full);
    return entry.name.endsWith('.test.ts') ? [full] : [];
  });

const files = findTests(join(root, 'src')).sort();
const failures = [];

for (const file of files) {
  const label = relative(root, file);
  const result = spawnSync(process.execPath, ['--import', 'tsx', file], { stdio: 'inherit' });
  if (result.status !== 0) failures.push(label);
}

console.log(`\n${files.length - failures.length}/${files.length} test files passed`);
if (failures.length) {
  console.error(`Failed:\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
