import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

function run(binary, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { env: process.env, stdio: 'inherit', ...options })
    child.once('error', reject)
    child.once('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`${binary} exited with code ${code ?? 'null'} (${signal || 'no signal'})`)))
  })
}

// The hosted public-demo tooling (scripts/demo-bootstrap.ts and scripts/demo-reset-loop.mjs)
// is not part of the open-source repository. Skip the demo bootstrap when it is absent so a stray
// STOCKIMS_DEMO_MODE=true does not crash startup. Leave STOCKIMS_DEMO_MODE unset for normal use.
const demoToolingPresent = existsSync('scripts/demo-bootstrap.ts') && existsSync('scripts/demo-reset-loop.mjs')
if (process.env.STOCKIMS_DEMO_MODE === 'true' && !demoToolingPresent) {
  console.warn('[DEMO] STOCKIMS_DEMO_MODE=true was set, but the demo tooling is not installed; skipping the demo bootstrap. Unset STOCKIMS_DEMO_MODE for normal use.')
}

if (process.env.STOCKIMS_DEMO_MODE === 'true' && demoToolingPresent) {
  await run(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/demo-bootstrap.ts'])
  if (process.env.STOCKIMS_DEMO_SESSION_OVERLAY !== 'true') {
    const resetLoop = spawn(process.execPath, ['scripts/demo-reset-loop.mjs'], { env: process.env, stdio: 'inherit' })
    resetLoop.unref()
  } else {
    console.log('[DEMO] Per-session copy-on-write overlays enabled; global reset loop is disabled.')
  }
}

const server = spawn(process.execPath, ['.next/standalone/server.js'], { env: process.env, stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
server.once('exit', (code) => process.exit(code ?? 1))
