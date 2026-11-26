/**
 * Runs `prisma generate` directly via Node (without an extra npx/shell wrapper)
 * with constrained Rust Tokio/Rayon thread pools so `npm install` on shared
 * 64-core container hosts does not exceed thread limits.
 */
const { spawnSync } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const prismaCli = path.join(rootDir, 'node_modules', 'prisma', 'build', 'index.js');

const result = spawnSync(process.execPath, [prismaCli, 'generate'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    TOKIO_WORKER_THREADS: '1',
    RAYON_NUM_THREADS: '1',
    UV_THREADPOOL_SIZE: '1',
  },
  cwd: rootDir,
});

if (result.error) {
  console.error('[postinstall] Failed to run prisma generate:', result.error);
  process.exit(1);
}
if (result.status !== 0) {
  process.exit(result.status || 1);
}
