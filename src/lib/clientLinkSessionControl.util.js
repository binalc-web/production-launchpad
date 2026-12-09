/**
 * Client-link session handover and revision-menu rules.
 * Take control must leave website chat usable, and past revisions stay selectable.
 */

/**
 * @param {unknown} payload
 * @returns {null | { active: boolean, takenAt: string | null, holder: object | null, heldByMe: boolean }}
 */
export function normalizePreviewDesktopControl(payload) {
  if (!payload || typeof payload !== "object") return null;
  const record = /** @type {Record<string, unknown>} */ (payload);
  const nested =
    record.active == null && record.control && typeof record.control === "object"
      ? /** @type {Record<string, unknown>} */ (record.control)
      : record;
  const holder =
    nested.holder && typeof nested.holder === "object"
      ? /** @type {Record<string, unknown>} */ (nested.holder)
      : null;
  return {
    active: Boolean(nested.active),
    takenAt: typeof nested.takenAt === "string" ? nested.takenAt : null,
    holder,
    heldByMe: nested.heldByMe === true || nested.self === true,
  };
}

/**
 * Website chat stays blocked only while someone else still holds preview control.
 * A successful Take control (`viewerHasControl`) or the same hold we just released
 * must not grey out the composer — including when a stale poll still says active.
 *
 * @param {ReturnType<typeof normalizePreviewDesktopControl>} control
 * @param {{ viewerHasControl?: boolean, releasedTakenAt?: string | null }} [opts]
 */
export function shouldBlockChatForPreviewControl(control, opts = {}) {
  if (!control?.active) return false;
  if (opts.viewerHasControl || control.heldByMe) return false;
  if (opts.releasedTakenAt !== undefined && control.takenAt === opts.releasedTakenAt) return false;
  return true;
}

/**
 * After Take control, bind chat to the live release. A historical revision the
 * user was only inspecting must not keep the composer locked.
 *
 * @param {Array<{ id?: number, status?: string, versions?: Array<{ isActive?: boolean }> }> | null | undefined} releases
 * @returns {number | null}
 */
export function chatReleaseIdAfterTakeControl(releases) {
  const list = Array.isArray(releases) ? releases : [];
  const live = list.find((release) => {
    const status = String(release?.status ?? "").toLowerCase();
    const hasLiveVersion = (release?.versions || []).some((version) => version?.isActive);
    return status === "active" && hasLiveVersion && release?.id != null;
  });
  return live ? Number(live.id) : null;
}

/**
 * The revision menu stays enabled so earlier revisions can be opened and inspected.
 * An in-flight preview switch and a running backend plan agent pause chat elsewhere;
 * they must not grey out this selector.
 *
 * @param {{ switching?: boolean, controlsDisabled?: boolean }} [_opts]
 */
export function isClientLinkRevisionSelectDisabled(_opts = {}) {
  return false;
}

/**
 * Past revisions are selectable. Only a row with no id cannot be switched to.
 * @param {{ id?: unknown, isActive?: boolean } | null | undefined} version
 */
export function isClientLinkRevisionOptionDisabled(version) {
  if (version?.id == null) return true;
  const id = String(version.id).trim();
  return id === "" || id === "undefined" || id === "null";
}

/**
 * Radix Select treats `""` as an invalid value and the trigger stops opening.
 * When every revision is historical (no active id), return undefined so the menu still opens.
 *
 * @param {{ selectedValue?: string, selectedVersionId?: unknown, activeVersionId?: unknown }} ids
 * @returns {string | undefined}
 */
export function clientLinkRevisionSelectValue({
  selectedValue,
  selectedVersionId,
  activeVersionId,
} = {}) {
  const candidates = [selectedValue, selectedVersionId, activeVersionId];
  for (const candidate of candidates) {
    if (candidate == null) continue;
    const value = String(candidate).trim();
    if (!value || value === "undefined" || value === "null") continue;
    return value;
  }
  return undefined;
}
