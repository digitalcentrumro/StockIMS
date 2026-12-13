import { validateEnvironmentVariables } from './lib/env-validation'

export function register(): void | Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    validateEnvironmentVariables()

    const { registerNodeServices } = require('./instrumentation-node')

    return registerNodeServices()
  }
}