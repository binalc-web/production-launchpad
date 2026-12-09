import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  fetchPreviewDesktopControl,
  fetchPreviewDesktopControlPublic,
  forceReleasePreviewDesktopControl,
  openPreviewDesktopControlSocket,
} from "@/api";
import {
  absorbOwnedPreviewControl,
  ownedTakenAtsAfterTakeControl,
} from "@/lib/clientLinkSessionControl.util";

/**
 * Shows who holds Preview Desktop control and while it is held.
 * Live agent progress stays on the desktop app.
 */
export function PreviewDesktopControlBanner({ projectId, onHeldChange, onTakeControl }) {
  const [control, setControl] = useState(null);
  const [canForce, setCanForce] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState("");
  const [viewerHasControl, setViewerHasControl] = useState(false);
  /** `owned` while this viewer has taken the session; stamps in the set must not re-pause chat. */
  const phaseRef = useRef("foreign");
  const ownedTakenAtsRef = useRef(new Set());
  const onHeldChangeRef = useRef(onHeldChange);
  const onTakeControlRef = useRef(onTakeControl);
  useEffect(() => {
    onHeldChangeRef.current = onHeldChange;
  }, [onHeldChange]);
  useEffect(() => {
    onTakeControlRef.current = onTakeControl;
  }, [onTakeControl]);

  const publishControl = useCallback((pub) => {
    const next = absorbOwnedPreviewControl(ownedTakenAtsRef.current, pub, phaseRef.current);
    phaseRef.current = next.phase;
    ownedTakenAtsRef.current = next.ownedTakenAts;
    setControl(next.control);
    setViewerHasControl(next.phase === "owned" && Boolean(next.control?.active));
    onHeldChangeRef.current?.(next.blockChat);
    return next;
  }, []);

  const applyControl = useCallback(
    (pub) => {
      publishControl(pub);
    },
    [publishControl],
  );

  /** One-off snapshot (after a force release, or while the socket is down). Not a poll. */
  const refresh = useCallback(async () => {
    const id = Number(projectId);
    if (!Number.isInteger(id) || id < 1) {
      applyControl(null);
      return;
    }
    try {
      applyControl(await fetchPreviewDesktopControlPublic(id));
    } catch {
      applyControl(null);
    }
  }, [projectId, applyControl]);

  // The socket pushes the current state on connect and every take/release afterwards.
  useEffect(() => {
    const id = Number(projectId);
    if (!Number.isInteger(id) || id < 1) {
      applyControl(null);
      return undefined;
    }
    return openPreviewDesktopControlSocket(id, {
      onControl: applyControl,
      // Reconnects with backoff; take a single snapshot so the banner is not stale meanwhile.
      onDisconnect: () => void refresh(),
    });
  }, [projectId, applyControl, refresh]);

  // Only needed while the banner is showing, and it changes only when control changes hands.
  const takenAt = control?.takenAt ?? null;
  const active = Boolean(control?.active);
  useEffect(() => {
    const id = Number(projectId);
    if (!active || !Number.isInteger(id) || id < 1) {
      setCanForce(false);
      return undefined;
    }
    let cancelled = false;
    fetchPreviewDesktopControl(id)
      .then((auth) => {
        if (!cancelled) setCanForce(Boolean(auth?.canForceRelease));
      })
      .catch(() => {
        if (!cancelled) setCanForce(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, active, takenAt]);

  if (!control?.active) return null;
  const name = control.holder?.name || "Someone";
  const since = control.takenAt ? new Date(control.takenAt).toLocaleString() : "";
  const chatPaused = !viewerHasControl;

  const handleTakeControl = () => {
    const previousTakenAt = control?.takenAt ?? null;
    setReleasing(true);
    setError("");
    phaseRef.current = "owned";
    ownedTakenAtsRef.current = ownedTakenAtsAfterTakeControl(previousTakenAt, null);
    onHeldChangeRef.current?.(false);
    forceReleasePreviewDesktopControl(projectId)
      .then(async (data) => {
        ownedTakenAtsRef.current = ownedTakenAtsAfterTakeControl(previousTakenAt, data);
        phaseRef.current = "owned";
        onTakeControlRef.current?.();
        await refresh();
      })
      .catch((err) => {
        phaseRef.current = "foreign";
        ownedTakenAtsRef.current = new Set();
        setViewerHasControl(false);
        onHeldChangeRef.current?.(true);
        setError(err?.response?.data?.error || err?.error || "Could not take control.");
      })
      .finally(() => setReleasing(false));
  };

  return (
    <div className="mx-4 mt-3 rounded-lg border border-amber-300/80 bg-amber-50 px-3 py-3 text-xs leading-relaxed text-amber-950">
      <p>
        {chatPaused ? (
          <>
            <span className="font-semibold">{name}</span> has taken preview control
            {since ? ` since ${since}` : ""}. Take control to hand the session back to this chat.
            Prompts sent from the desktop app still show up here after each run finishes.
          </>
        ) : (
          <>
            You have control of this preview. Chat is ready — send a message whenever you want.
          </>
        )}
      </p>
      {chatPaused ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2"
          disabled={releasing}
          title={
            canForce
              ? "Hand this session back to website chat"
              : "Take control so you can chat with the agent"
          }
          onClick={handleTakeControl}
        >
          {releasing ? "Taking control…" : "Take control"}
        </Button>
      ) : null}
      {error ? <p className="mt-2 text-destructive">{error}</p> : null}
    </div>
  );
}
