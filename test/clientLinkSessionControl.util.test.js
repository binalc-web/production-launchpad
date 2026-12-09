import assert from "node:assert/strict";
import test from "node:test";
import {
  chatReleaseIdAfterTakeControl,
  clientLinkRevisionSelectValue,
  isClientLinkRevisionOptionDisabled,
  isClientLinkRevisionSelectDisabled,
  normalizePreviewDesktopControl,
  shouldBlockChatForPreviewControl,
} from "../src/lib/clientLinkSessionControl.util.js";

test("take control does not keep website chat blocked on a stale hold", () => {
  const held = normalizePreviewDesktopControl({
    active: true,
    takenAt: "2026-12-09T09:00:00.000Z",
    holder: { name: "Hemil" },
  });
  assert.equal(shouldBlockChatForPreviewControl(held), true);
  assert.equal(
    shouldBlockChatForPreviewControl(held, {
      viewerHasControl: true,
      releasedTakenAt: held.takenAt,
    }),
    false,
  );
  assert.equal(
    shouldBlockChatForPreviewControl(held, { releasedTakenAt: held.takenAt }),
    false,
  );
  assert.equal(shouldBlockChatForPreviewControl({ ...held, heldByMe: true }), false);
  assert.equal(
    shouldBlockChatForPreviewControl(
      { ...held, takenAt: "2026-12-09T09:05:00.000Z" },
      { releasedTakenAt: held.takenAt },
    ),
    true,
  );
  assert.equal(shouldBlockChatForPreviewControl({ ...held, active: false }), false);
});

test("take control unwraps a nested control payload and hands chat to the live release", () => {
  const nested = normalizePreviewDesktopControl({
    control: { active: true, takenAt: "t1", heldByMe: true },
  });
  assert.equal(nested.active, true);
  assert.equal(nested.heldByMe, true);
  assert.equal(shouldBlockChatForPreviewControl(nested), false);

  const releaseId = chatReleaseIdAfterTakeControl([
    { id: 4, status: "locked", versions: [{ id: 10, isActive: false }] },
    { id: 9, status: "active", versions: [{ id: 11, isActive: true }] },
  ]);
  assert.equal(releaseId, 9);
  assert.equal(
    chatReleaseIdAfterTakeControl([{ id: 4, status: "locked", versions: [{ id: 10, isActive: false }] }]),
    null,
  );
});

test("revision selector stays enabled for past versions", () => {
  assert.equal(
    isClientLinkRevisionSelectDisabled({ switching: true, controlsDisabled: true }),
    false,
  );
  assert.equal(isClientLinkRevisionOptionDisabled({ id: 12, isActive: false }), false);
  assert.equal(isClientLinkRevisionOptionDisabled({ id: 3, isActive: true }), false);
  assert.equal(isClientLinkRevisionOptionDisabled({ isActive: false }), true);
  assert.equal(
    clientLinkRevisionSelectValue({ selectedValue: "", activeVersionId: null }),
    undefined,
  );
  assert.equal(
    clientLinkRevisionSelectValue({ selectedVersionId: 12, activeVersionId: 3 }),
    "12",
  );
});
