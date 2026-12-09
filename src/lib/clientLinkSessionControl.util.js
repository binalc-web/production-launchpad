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
 * After Take control, stamps in `ownedTakenAts` (the hold we released and the hold
 * the server assigned us) must not grey out the composer, even if a stale poll
 * still says active. A later stamp means someone else took the session again.
 *
 * @param {ReturnType<typeof normalizePreviewDesktopControl>} control
 * @param {{ viewerHasControl?: boolean, releasedTakenAt?: string | null, ownedTakenAts?: Set<string | null> }} [opts]
 */
export function shouldBlockChatForPreviewControl(control, opts = {}) {
  if (!control?.active) return false;
  if (opts.viewerHasControl || control.heldByMe) return false;
  if (opts.ownedTakenAts?.has(control.takenAt ?? null)) return false;
  if (opts.releasedTakenAt !== undefined && control.takenAt === opts.releasedTakenAt) return false;
  return true;
}

/**
 * Stamps that belong to the viewer after a successful Take control.
 * @param {string | null | undefined} previousTakenAt
 * @param {unknown} response
 * @returns {Set<string | null>}
 */
export function ownedTakenAtsAfterTakeControl(previousTakenAt, response) {
  const owned = new Set();
  owned.add(previousTakenAt ?? null);
  const next = normalizePreviewDesktopControl(response);
  if (next?.takenAt) owned.add(next.takenAt);
  return owned;
}

/**
 * Fold one control snapshot into the Take control state machine.
 * While `phase` is `owned`, every stamp we see is ours — a refresh that still
 * says active must not pause chat. After the hold drops (`idle`), only those
 * stamps stay unblocked; a new stamp pauses chat again.
 *
 * @param {Iterable<string | null> | null | undefined} ownedTakenAts
 * @param {unknown} payload
 * @param {"foreign" | "owned" | "idle"} [phase]
 */
export function absorbOwnedPreviewControl(ownedTakenAts, payload, phase = "foreign") {
  const owned = new Set(ownedTakenAts || []);
  const control = normalizePreviewDesktopControl(payload);
  if (phase === "owned") {
    owned.add(control?.takenAt ?? null);
    return {
      phase: control?.active ? "owned" : "idle",
      ownedTakenAts: owned,
      blockChat: false,
      control,
    };
  }
  if (control?.heldByMe || owned.has(control?.takenAt ?? null)) {
    return { phase, ownedTakenAts: owned, blockChat: false, control };
  }
  const blockChat = Boolean(control?.active);
  return {
    phase: blockChat ? "foreign" : "idle",
    ownedTakenAts: owned,
    blockChat,
    control,
  };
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
