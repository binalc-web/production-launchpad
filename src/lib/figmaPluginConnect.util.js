/**
 * The Figma plugin opens LaunchPad with a write key, then polls until
 * POST /api/figma/complete stores the new session token. That same call is what
 * unblocks the plugin's screen list. Axios has no default timeout, and the API
 * proxy holds the socket for about two hours, so a stuck handoff leaves both
 * this page and the plugin spinner up with no error (reported at 1.5h+).
 */
export const FIGMA_PLUGIN_COMPLETE_TIMEOUT_MS = 60_000;

export const FIGMA_PLUGIN_SCREENS_TIMEOUT_MESSAGE =
  "Figma screens didn't finish loading. The connection timed out — try again.";

export const FIGMA_PLUGIN_COMPLETE_FAILURE_MESSAGE = "Failed to complete Figma login";

/**
 * @param {unknown} error Axios (or similar) rejection from the plugin complete call.
 * @returns {string}
 */
export function figmaPluginCompleteFailureMessage(error) {
  const code = error && typeof error === "object" ? error.code : undefined;
  const message =
    error && typeof error === "object" && typeof error.message === "string" ? error.message : "";
  if (code === "ECONNABORTED" || code === "ETIMEDOUT" || /timeout/i.test(message)) {
    return FIGMA_PLUGIN_SCREENS_TIMEOUT_MESSAGE;
  }
  const data = error && typeof error === "object" ? error.response?.data : undefined;
  const apiError = data && typeof data.error === "string" ? data.error.trim() : "";
  return apiError || FIGMA_PLUGIN_COMPLETE_FAILURE_MESSAGE;
}

/**
 * POST the plugin write-key handoff and always resolve to a body or `{ error }`.
 * `post` is `(body, config) => Promise<{ data }>`.
 * @param {(body: object, config: { timeout: number }) => Promise<{ data?: object }>} post
 * @param {{ state: string, accessToken: string, refreshToken?: string, timeoutMs?: number }} input
 */
export async function postFigmaPluginComplete(post, input) {
  const body = { state: input.state, access_token: input.accessToken };
  const refresh = typeof input.refreshToken === "string" ? input.refreshToken.trim() : "";
  if (refresh) body.refresh_token = refresh;
  const timeout = input.timeoutMs ?? FIGMA_PLUGIN_COMPLETE_TIMEOUT_MS;
  try {
    const response = await post(body, { timeout });
    return response?.data ?? {};
  } catch (error) {
    return { error: figmaPluginCompleteFailureMessage(error) };
  }
}
