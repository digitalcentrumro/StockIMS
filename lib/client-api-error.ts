interface ApiErrorBody {
  error?: string
  message?: string
  details?: unknown
  missingFields?: string[]
}

const GENERIC_SERVER_ERRORS = new Set([
  'An error occurred. Please try again later.',
  'Internal Server Error',
])

export async function getApiErrorMessage(response: Response, fallback: string) {
  if (response.status === 401) {
    return 'Your session has expired or is no longer valid. Sign in again, reopen this panel, and retry the operation.'
  }
  if (response.status === 403) {
    return 'Your account does not have permission to manage integrations. An Owner account is required.'
  }
  if (response.status === 404) {
    return 'This integration configuration no longer exists. Refresh the page and configure it again.'
  }
  if (response.status === 429) {
    return 'The provider or server is temporarily rate-limiting requests. Wait a moment and try again.'
  }

  const body = await response.json().catch(() => ({})) as ApiErrorBody
  const serverMessage = body.error || body.message

  if (response.status === 409) {
    return serverMessage || 'The integration was changed by another request. Refresh its configuration and retry.'
  }
  if (body.missingFields?.length) {
    return `${serverMessage || 'The integration is incomplete'} Missing: ${body.missingFields.join(', ')}.`
  }
  if (serverMessage && !GENERIC_SERVER_ERRORS.has(serverMessage)) {
    return serverMessage
  }
  if (response.status >= 500) {
    return `${fallback} The server could not complete the request. Check the integration values and retry; if it continues, review the application logs.`
  }
  return serverMessage || fallback
}

export function getNetworkErrorMessage(error: unknown, fallback: string) {
  if (error instanceof TypeError) {
    return `${fallback} The browser could not reach the application server. Check your connection and retry.`
  }
  return error instanceof Error ? error.message : fallback
}
