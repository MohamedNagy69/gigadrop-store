/**
 * Cross-platform Hostinger-safe production build runner.
 * Enforces strict single-thread limits on Rust Tokio (@next/swc & Prisma),
 * Rayon, libuv, and libvips (sharp) BEFORE spawning build processes to
 * prevent EAGAIN (os error 11: Resource temporarily unavailable) on
 * shared 64-core container hosts with low pids.max / ulimit -u limits.
 */
const { spawnSync } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

const buildEnv = {
  ...process.env,
  TOKIO_WORKER_THREADS: '1',
  RAYON_NUM_THREADS: '1',
  UV_THREADPOOL_SIZE: '1',
  VIPS_CONCURRENCY: '1',
  TURBO_ENGINE_READ_CONCURRENCY: '1',
  TURBO_ENGINE_WRITE_CONCURRENCY: '1',
  NEXT_TELEMETRY_DISABLED: '1',
};

function runNodeScript(label, scriptPath, args = []) {
  console.log(`[build] Running: ${label}...`);
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    stdio: 'inherit',
    env: buildEnv,
    cwd: rootDir,
  });

  if (result.error) {
    console.error(`[build] Error executing ${label}:`, result.error);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[build] ${label} exited with code ${result.status}`);
    process.exit(result.status || 1);
  }
}

runNodeScript('verify-sharp', path.join(rootDir, 'scripts', 'verify-sharp.js'));
runNodeScript(
  'prisma generate',
  path.join(rootDir, 'node_modules', 'prisma', 'build', 'index.js'),
  ['generate']
);
runNodeScript(
  'next build --webpack',
  path.join(rootDir, 'node_modules', 'next', 'dist', 'bin', 'next'),
  ['build', '--webpack']
);
