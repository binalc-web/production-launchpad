import test from "node:test";
import assert from "node:assert/strict";
import {
  FIGMA_PLUGIN_COMPLETE_TIMEOUT_MS,
  FIGMA_PLUGIN_SCREENS_TIMEOUT_MESSAGE,
  figmaPluginCompleteFailureMessage,
  postFigmaPluginComplete,
} from "../src/lib/figmaPluginConnect.util.js";

test("plugin complete is bounded well under the proxy's multi-hour hold", () => {
  assert.ok(FIGMA_PLUGIN_COMPLETE_TIMEOUT_MS > 0);
  assert.ok(FIGMA_PLUGIN_COMPLETE_TIMEOUT_MS <= 120_000);
});

test("a hung plugin complete becomes a screen-sync timeout the UI can retry", () => {
  const axiosTimeout = {
    code: "ECONNABORTED",
    message: "timeout of 60000ms exceeded",
  };
  assert.equal(
    figmaPluginCompleteFailureMessage(axiosTimeout),
    FIGMA_PLUGIN_SCREENS_TIMEOUT_MESSAGE,
  );
  assert.equal(
    figmaPluginCompleteFailureMessage({ code: "ETIMEDOUT", message: "socket hang up" }),
    FIGMA_PLUGIN_SCREENS_TIMEOUT_MESSAGE,
  );
});

test("API errors stay specific and empty failures stay generic", () => {
  assert.equal(
    figmaPluginCompleteFailureMessage({ response: { data: { error: "Invalid write key" } } }),
    "Invalid write key",
  );
  assert.equal(figmaPluginCompleteFailureMessage({}), "Failed to complete Figma login");
  assert.equal(figmaPluginCompleteFailureMessage(null), "Failed to complete Figma login");
});

test("postFigmaPluginComplete sends the timeout and maps a hang to an error body", async () => {
  let seen;
  const hung = postFigmaPluginComplete(
    async (body, config) => {
      seen = { body, config };
      const error = new Error("timeout of 60000ms exceeded");
      error.code = "ECONNABORTED";
      throw error;
    },
    {
      state: "write-key",
      accessToken: "id-token",
      refreshToken: "  refresh  ",
    },
  );
  assert.deepEqual(await hung, { error: FIGMA_PLUGIN_SCREENS_TIMEOUT_MESSAGE });
  assert.equal(seen.config.timeout, FIGMA_PLUGIN_COMPLETE_TIMEOUT_MS);
  assert.deepEqual(seen.body, {
    state: "write-key",
    access_token: "id-token",
    refresh_token: "refresh",
  });

  const ok = await postFigmaPluginComplete(async () => ({ data: { ok: true } }), {
    state: "write-key",
    accessToken: "id-token",
    refreshToken: "",
  });
  assert.deepEqual(ok, { ok: true });
});
