import test from "node:test";
import assert from "node:assert/strict";
import {
  findQueuedItemForSend,
  formatChatQueueSteerFailure,
  formatQueuedSendToast,
  isChatQueueCancelAlreadyGoneError,
  isChatQueueTransientSendError,
  isQueuedChatSendResult,
  isWaitingQueuedChatStatus,
  recoverSendAfterLongRunningConflict,
  shouldReconnectAfterQueueChange,
  shouldRefreshTranscriptForQueueChange,
  shouldRenderChatMessageQueuePanel,
} from "../src/lib/chatMessageQueue.util.js";

test("isQueuedChatSendResult", () => {
  assert.equal(isQueuedChatSendResult({ queued: true }), true);
  assert.equal(isQueuedChatSendResult({ queued: false }), false);
  assert.equal(isQueuedChatSendResult(null), false);
});

test("formatQueuedSendToast with position and count", () => {
  assert.equal(
    formatQueuedSendToast({ queuePosition: 2, queuedCount: 3 }),
    "Message queued (#2 of 3).",
  );
});

test("formatQueuedSendToast with count only", () => {
  assert.equal(formatQueuedSendToast({ queuedCount: 1 }), "Message queued.");
  assert.equal(formatQueuedSendToast({ queuedCount: 4 }), "4 messages in queue.");
});

test("formatQueuedSendToast fallback", () => {
  assert.equal(formatQueuedSendToast({}), "Message queued.");
});

test("isDispatchingChatQueueItem detects sending state", async () => {
  const { isDispatchingChatQueueItem, formatQueuedDispatchingLabel } =
    await import("../src/lib/chatMessageQueue.util.js");
  assert.equal(isDispatchingChatQueueItem({ queueStatus: "dispatching" }), true);
  assert.equal(isDispatchingChatQueueItem({ queueStatus: "queued" }), false);
  assert.equal(formatQueuedDispatchingLabel(), "Sending queued message to the agent");
});

test("isChatQueueCancelAlreadyGoneError treats Axios/API 404 as already gone", () => {
  assert.equal(isChatQueueCancelAlreadyGoneError({ response: { status: 404 } }), true);
  assert.equal(isChatQueueCancelAlreadyGoneError({ status: 404 }), true);
  assert.equal(isChatQueueCancelAlreadyGoneError({ statusCode: 404 }), true);
  assert.equal(isChatQueueCancelAlreadyGoneError({ response: { status: 500 } }), false);
  assert.equal(isChatQueueCancelAlreadyGoneError({ message: "Network Error" }), false);
  assert.equal(isChatQueueCancelAlreadyGoneError(null), false);
});

test("isWaitingQueuedChatStatus hides only waiting rows from the transcript", () => {
  assert.equal(isWaitingQueuedChatStatus("queued"), true);
  assert.equal(isWaitingQueuedChatStatus("dispatching"), false);
  assert.equal(isWaitingQueuedChatStatus(null), false);
});

test("shouldRenderChatMessageQueuePanel hides empty queue even while loading", () => {
  assert.equal(shouldRenderChatMessageQueuePanel([]), false);
  assert.equal(shouldRenderChatMessageQueuePanel(null), false);
  assert.equal(shouldRenderChatMessageQueuePanel([{ id: 1, queueStatus: "queued" }]), true);
});

test("shouldRefreshTranscriptForQueueChange when a queued prompt starts sending or leaves", () => {
  const queued = [{ id: 1, queueStatus: "queued" }];
  const sending = [{ id: 1, queueStatus: "dispatching" }];
  assert.equal(shouldRefreshTranscriptForQueueChange(queued, sending), true);
  assert.equal(
    shouldRefreshTranscriptForQueueChange(queued, sending, { previousTurnLive: true }),
    false,
  );
  assert.equal(shouldRefreshTranscriptForQueueChange(sending, []), true);
  assert.equal(shouldRefreshTranscriptForQueueChange([], queued), false);
  assert.equal(shouldRefreshTranscriptForQueueChange(queued, queued), false);
  assert.equal(
    shouldRefreshTranscriptForQueueChange(
      [
        { id: 1, queueStatus: "queued" },
        { id: 2, queueStatus: "queued" },
      ],
      [{ id: 2, queueStatus: "queued" }],
    ),
    true,
  );
});

test("isChatQueueTransientSendError covers busy, blocked, and timeout sends", () => {
  assert.equal(isChatQueueTransientSendError({ response: { status: 409 } }), true);
  assert.equal(isChatQueueTransientSendError({ code: "CHAT_AGENT_BUSY" }), true);
  assert.equal(
    isChatQueueTransientSendError({ response: { data: { error: "Follow-up blocked." } } }),
    true,
  );
  assert.equal(isChatQueueTransientSendError({ code: "ECONNABORTED", message: "timeout" }), true);
  assert.equal(isChatQueueTransientSendError({ response: { status: 400 } }), false);
  assert.equal(isChatQueueTransientSendError({ response: { status: 404 } }), false);
});

test("formatChatQueueSteerFailure keeps a busy Send now in the queue", () => {
  assert.deepEqual(formatChatQueueSteerFailure({ response: { status: 409 } }), {
    deferred: true,
    message: "Still queued. It will send when the agent finishes this turn.",
  });
  assert.equal(
    formatChatQueueSteerFailure({ message: "Request failed with status code 500" }).deferred,
    false,
  );
  assert.match(
    formatChatQueueSteerFailure({ response: { data: { error: "Queue is closed." } } }).message,
    /Queue is closed/,
  );
});

test("recoverSendAfterLongRunningConflict treats a landed queue row as success", async () => {
  const calls = [];
  const result = await recoverSendAfterLongRunningConflict({
    error: { response: { status: 409, data: { code: "CHAT_AGENT_BUSY" } } },
    text: "Tighten the header spacing",
    loadQueue: async () => {
      calls.push("queue");
      return [
        {
          id: 9,
          text: "Tighten the header spacing",
          queueStatus: "queued",
          queuePosition: 1,
        },
      ];
    },
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(result, { queued: true, queuePosition: 1, queuedCount: 1 });
});

test("recoverSendAfterLongRunningConflict accepts a follow-up the status already shows", async () => {
  const sentAt = Date.now();
  const result = await recoverSendAfterLongRunningConflict({
    error: { code: "ECONNABORTED", message: "timeout of 60000ms exceeded" },
    text: "Remove avatar",
    sentAtMs: sentAt,
    loadQueue: async () => [],
    loadStatus: async () => ({
      busy: true,
      generationState: "running",
      generationRequestId: "srv-req-1",
    }),
    loadRows: async () => [
      {
        role: "user",
        text: "Remove avatar",
        createdAt: new Date(sentAt + 500).toISOString(),
      },
    ],
    recoverAccepted: (st, opts) =>
      Boolean(st?.generationRequestId) && opts.lastUserRow?.text === opts.sentText,
  });
  assert.deepEqual(result, { accepted: true });
});

test("findQueuedItemForSend matches id before text", () => {
  const items = [
    { id: 2, text: "other" },
    { id: 4, content: "same words" },
  ];
  assert.equal(findQueuedItemForSend(items, { messageId: 4, text: "missing" })?.id, 4);
  assert.equal(findQueuedItemForSend(items, { text: "same words" })?.id, 4);
  assert.equal(findQueuedItemForSend(items, { text: "nope" }), null);
});

test("shouldReconnectAfterQueueChange only when the queue empties", () => {
  const sending = [{ id: 1, queueStatus: "dispatching" }];
  assert.equal(shouldReconnectAfterQueueChange(sending, []), true);
  assert.equal(shouldReconnectAfterQueueChange([{ id: 1, queueStatus: "queued" }], sending), false);
  assert.equal(shouldReconnectAfterQueueChange([], sending), false);
});
