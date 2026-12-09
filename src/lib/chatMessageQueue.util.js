/**
 * User-facing copy for server-persisted chat message queues.
 */

/** @param {{ queued?: boolean } | null | undefined} result */
export function isQueuedChatSendResult(result) {
  return Boolean(result?.queued);
}

/**
 * @param {{ queueStatus?: string | null } | null | undefined} item
 */
export function isDispatchingChatQueueItem(item) {
  return String(item?.queueStatus || "").toLowerCase() === "dispatching";
}

/** Waiting in the queue — not yet sent to the agent. */
export function isWaitingQueuedChatStatus(status) {
  return String(status || "").toLowerCase() === "queued";
}

/** @param {string | null | undefined} status */
export function isOutboundQueuedChatStatus(status) {
  const s = String(status || "").toLowerCase();
  return s === "queued" || s === "dispatching";
}

/** Hide the queue card when there is nothing to show — including while a background reload spins. */
export function shouldRenderChatMessageQueuePanel(items) {
  return Array.isArray(items) && items.length > 0;
}

/**
 * Refresh the transcript when a queued prompt starts sending (if the previous
 * turn is no longer live), or the queue empties after dispatch.
 */
export function shouldRefreshTranscriptForQueueChange(
  prevItems,
  nextItems,
  { previousTurnLive = false } = {},
) {
  const prev = Array.isArray(prevItems) ? prevItems : [];
  const next = Array.isArray(nextItems) ? nextItems : [];
  if (prev.length > 0 && next.length === 0) return true;
  if (next.length > 0 && next.length < prev.length) return true;
  const prevDispatching = prev.some(isDispatchingChatQueueItem);
  const nextDispatching = next.some(isDispatchingChatQueueItem);
  if (!prevDispatching && nextDispatching && !previousTurnLive) return true;
  return false;
}

/** Reconnect live SSE after the queue item has been handed to the agent. */
export function shouldReconnectAfterQueueChange(prevItems, nextItems) {
  const prev = Array.isArray(prevItems) ? prevItems : [];
  const next = Array.isArray(nextItems) ? nextItems : [];
  return prev.length > 0 && next.length === 0;
}

export function formatQueuedDispatchingLabel() {
  return "Sending queued message to the agent";
}

/**
 * HTTP status from Axios or an already-unwrapped API error.
 * @param {unknown} error
 */
export function readChatQueueErrorStatus(error) {
  if (!error || typeof error !== "object") return 0;
  const status = Number(
    /** @type {{ response?: { status?: number }, status?: number, statusCode?: number }} */ (error)
      .response?.status ??
      /** @type {{ status?: number }} */ (error).status ??
      /** @type {{ statusCode?: number }} */ (error).statusCode,
  );
  return Number.isInteger(status) ? status : 0;
}

/**
 * @param {unknown} error
 * @returns {string}
 */
export function readChatQueueErrorCode(error) {
  if (!error || typeof error !== "object") return "";
  const data =
    /** @type {{ response?: { data?: { code?: unknown } }, code?: unknown }} */ (error).response
      ?.data;
  const code = data?.code ?? /** @type {{ code?: unknown }} */ (error).code;
  return typeof code === "string" ? code : "";
}

/**
 * @param {unknown} error
 * @returns {string}
 */
export function readChatQueueErrorMessage(error) {
  if (!error || typeof error !== "object") return "";
  const data =
    /** @type {{ response?: { data?: { error?: unknown, message?: unknown } }, error?: unknown, message?: unknown }} */ (
      error
    ).response?.data;
  const fromBody = data?.error ?? data?.message;
  if (typeof fromBody === "string" && fromBody.trim()) return fromBody.trim();
  const own = /** @type {{ error?: unknown, message?: unknown }} */ (error).error;
  if (typeof own === "string" && own.trim()) return own.trim();
  const message = /** @type {{ message?: unknown }} */ (error).message;
  return typeof message === "string" ? message.trim() : "";
}

/**
 * Cancel raced the server (message already dispatched/cancelled) — treat as gone.
 * @param {unknown} error
 */
export function isChatQueueCancelAlreadyGoneError(error) {
  return readChatQueueErrorStatus(error) === 404;
}

/**
 * The agent is still inside a long turn, or the send raced a proxy timeout.
 * The queued row is still valid — this is not a hard failure.
 * @param {unknown} error
 */
export function isChatQueueTransientSendError(error) {
  const status = readChatQueueErrorStatus(error);
  if (
    status === 408 ||
    status === 409 ||
    status === 425 ||
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return true;
  }
  const code = readChatQueueErrorCode(error);
  if (code === "CHAT_AGENT_BUSY" || code === "ECONNABORTED" || code === "ETIMEDOUT") return true;
  const axiosCode = /** @type {{ code?: unknown }} */ (error)?.code;
  if (axiosCode === "ECONNABORTED" || axiosCode === "ETIMEDOUT") return true;
  const msg = readChatQueueErrorMessage(error).toLowerCase();
  if (!msg) return false;
  if (/follow[- ]?up\s*blocked/.test(msg)) return true;
  if (/still finishing your previous message/.test(msg)) return true;
  if (/another stakeholder/.test(msg)) return true;
  if (/timeout|timed out|network error|socket hang up|econnreset|econnaborted/.test(msg)) {
    return true;
  }
  return false;
}

/** @param {unknown} item */
export function queueItemText(item) {
  if (!item || typeof item !== "object") return "";
  const row = /** @type {{ text?: unknown, content?: unknown }} */ (item);
  if (typeof row.text === "string" && row.text.trim()) return row.text.trim();
  if (typeof row.content === "string" && row.content.trim()) return row.content.trim();
  return "";
}

/**
 * Match a send that landed in the queue even though the HTTP call failed.
 * @param {unknown} items
 * @param {{ messageId?: number | null, text?: string | null }} [opts]
 */
export function findQueuedItemForSend(items, { messageId, text } = {}) {
  const list = Array.isArray(items) ? items : [];
  const id = Number(messageId);
  if (Number.isInteger(id) && id > 0) {
    const byId = list.find((item) => Number(item?.id) === id);
    if (byId) return byId;
  }
  const expected = typeof text === "string" ? text.trim() : "";
  if (!expected) return null;
  return list.find((item) => queueItemText(item) === expected) ?? null;
}

/** @param {unknown} items @param {string|number} id */
export function isQueueItemPresent(items, id) {
  return (Array.isArray(items) ? items : []).some((item) => String(item?.id) === String(id));
}

/**
 * Copy for a Send now / steer failure. Transient conflicts stay queued.
 * @param {unknown} error
 * @returns {{ deferred: boolean, message: string }}
 */
export function formatChatQueueSteerFailure(error) {
  if (isChatQueueTransientSendError(error)) {
    return {
      deferred: true,
      message: "Still queued. It will send when the agent finishes this turn.",
    };
  }
  const raw = readChatQueueErrorMessage(error);
  const generic = !raw || /^request failed with status code\b/i.test(raw);
  return {
    deferred: false,
    message: generic ? "Could not send this message now. It stays in the queue." : raw,
  };
}

function queuedSendMessageId(error) {
  if (!error || typeof error !== "object") return null;
  const data =
    /** @type {{ response?: { data?: { userMessageId?: unknown } }, userMessageId?: unknown }} */ (
      error
    ).response?.data;
  const raw = data?.userMessageId ?? /** @type {{ userMessageId?: unknown }} */ (error).userMessageId;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * A follow-up POST during a long turn can fail after the server queued or
 * accepted it. Returns a success outcome when a later read proves that, else null.
 * @param {{
 *   error: unknown,
 *   text?: string,
 *   sentAtMs?: number,
 *   loadQueue?: () => Promise<unknown>,
 *   loadStatus?: () => Promise<unknown>,
 *   loadRows?: () => Promise<unknown>,
 *   recoverAccepted?: (st: unknown, opts: { sentText: string, sentAtMs: number, lastUserRow: object | null }) => boolean,
 * }} args
 */
export async function recoverSendAfterLongRunningConflict({
  error,
  text = "",
  sentAtMs = Date.now(),
  loadQueue,
  loadStatus,
  loadRows,
  recoverAccepted,
}) {
  const readQueue = async () => {
    if (typeof loadQueue !== "function") return null;
    try {
      const items = await loadQueue();
      return Array.isArray(items) ? items : null;
    } catch {
      return null;
    }
  };

  const matchIn = (items) =>
    items
      ? findQueuedItemForSend(items, { text, messageId: queuedSendMessageId(error) })
      : null;

  let items = await readQueue();
  let match = matchIn(items);
  if (!match && isChatQueueTransientSendError(error)) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    items = await readQueue();
    match = matchIn(items);
  }
  if (match) {
    const position = Number(match.queuePosition);
    return {
      queued: true,
      queuePosition: Number.isInteger(position) && position > 0 ? position : null,
      queuedCount: Array.isArray(items) ? items.length : null,
    };
  }
  if (typeof loadStatus !== "function" || typeof recoverAccepted !== "function") return null;
  try {
    const st = await loadStatus();
    const rows = typeof loadRows === "function" ? await loadRows() : null;
    const list = Array.isArray(rows) ? rows : [];
    const lastUser =
      [...list].reverse().find((row) => row?.role === "user" && !row?.isScratchPrompt) ?? null;
    if (
      recoverAccepted(st, {
        sentText: typeof text === "string" ? text : "",
        sentAtMs,
        lastUserRow: lastUser,
      })
    ) {
      return { accepted: true };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * @param {{ queuePosition?: number | null, queuedCount?: number | null }} [opts]
 * @returns {string}
 */
export function formatQueuedSendToast({ queuePosition, queuedCount } = {}) {
  const position = Number(queuePosition);
  const count = Number(queuedCount);
  if (Number.isInteger(position) && position > 0 && Number.isInteger(count) && count > 0) {
    return `Message queued (#${position} of ${count}).`;
  }
  if (Number.isInteger(count) && count > 0) {
    return count === 1 ? "Message queued." : `${count} messages in queue.`;
  }
  return "Message queued.";
}
