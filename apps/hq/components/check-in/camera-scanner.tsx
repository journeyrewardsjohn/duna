"use client";

import { findPassCode } from "@duna/core";
import { log } from "@duna/observability";
import { Button, Notice } from "@duna/ui/tideline";
import { useCallback, useEffect, useRef, useState } from "react";
import { decodeQrImage } from "./qr-decode";

type CameraState =
  "off" | "asking" | "starting" | "on" | "denied" | "unavailable" | "failed";

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/** The browser's own reader, where there is one. */
function nativeDetector(): Detector | undefined {
  const Native = (
    globalThis as unknown as {
      BarcodeDetector?: new (options: { formats: string[] }) => Detector;
    }
  ).BarcodeDetector;
  try {
    return Native ? new Native({ formats: ["qr_code"] }) : undefined;
  } catch {
    return undefined;
  }
}

const cameraPossible = () =>
  typeof navigator !== "undefined" &&
  typeof navigator.mediaDevices?.getUserMedia === "function" &&
  (typeof window === "undefined" || window.isSecureContext !== false);

/**
 * Reads a pass with this device's camera, in the page. The reason is given
 * before the browser asks; nothing is recorded or sent anywhere: each frame
 * is looked at on this device and dropped (the browser's own reader, or
 * Duna's small one in `qr-decode.ts`).
 */
export function CameraScanner({
  onScan,
  paused,
}: {
  readonly onScan: (code: string) => void;
  /** A result is on screen: keep the picture, stop reading. */
  readonly paused: boolean;
}) {
  const [state, setState] = useState<CameraState>("off");
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const last = useRef<{ code: string; at: number } | null>(null);
  const scanRef = useRef(onScan);
  const pausedRef = useRef(paused);
  useEffect(() => {
    scanRef.current = onScan;
    pausedRef.current = paused;
  });

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setState("off");
  }, []);

  const start = useCallback(async () => {
    if (!cameraPossible()) {
      setState("unavailable");
      return;
    }
    setState("starting");
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
      });
      stream.current = media;
      setState("on");
    } catch (error) {
      const name = (error as { name?: string } | null)?.name;
      log.info("hq.checkIn.camera.notStarted", { reason: name ?? "unknown" });
      setState(
        name === "NotAllowedError" || name === "SecurityError"
          ? "denied"
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "unavailable"
            : "failed",
      );
    }
  }, []);

  // Attach the stream once the <video> exists, and read frames.
  useEffect(() => {
    if (state !== "on" || !video.current || !stream.current) return;
    const element = video.current;
    element.srcObject = stream.current;
    void element.play().catch(() => undefined);
    const detector = nativeDetector();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    let busy = false;
    const read = async () => {
      if (busy || pausedRef.current || element.readyState < 2) return;
      busy = true;
      try {
        let text: string | undefined;
        if (detector) {
          text = (await detector.detect(element))[0]?.rawValue;
        } else if (context && element.videoWidth > 0) {
          const scale = Math.min(1, 640 / element.videoWidth);
          canvas.width = Math.round(element.videoWidth * scale);
          canvas.height = Math.round(element.videoHeight * scale);
          context.drawImage(element, 0, 0, canvas.width, canvas.height);
          const frame = context.getImageData(0, 0, canvas.width, canvas.height);
          text = decodeQrImage(frame.data, frame.width, frame.height);
        }
        const found = text ? findPassCode(text) : undefined;
        if (!found) return;
        // The same pass held in front of the camera is one scan.
        const now = Date.now();
        if (last.current?.code === found.code && now - last.current.at < 4000) {
          last.current = { code: found.code, at: now };
          return;
        }
        last.current = { code: found.code, at: now };
        scanRef.current(found.code);
      } catch {
        // A frame that could not be read: the next one is 180 ms away.
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => void read(), 180);
    return () => window.clearInterval(timer);
  }, [state]);

  useEffect(
    () => () => stream.current?.getTracks().forEach((track) => track.stop()),
    [],
  );

  if (state === "off") {
    return (
      <Button onClick={() => setState("asking")} variant="secondary">
        Use this device's camera
      </Button>
    );
  }
  if (state === "asking") {
    return (
      <Notice
        action={
          <span className="ci-row">
            <Button onClick={() => void start()} size="sm" variant="primary">
              Continue
            </Button>
            <Button onClick={() => setState("off")} size="sm" variant="ghost">
              Not now
            </Button>
          </span>
        }
        title="Duna will ask to use the camera"
        tone="warning"
      >
        The camera is used only to read pass codes held up to it. Nothing is
        recorded and no picture leaves this device.
      </Notice>
    );
  }
  if (state === "denied") {
    return (
      <Notice
        action={
          <Button onClick={() => void start()} size="sm" variant="secondary">
            Try again
          </Button>
        }
        role="alert"
        title="The camera is turned off for Duna HQ"
        tone="warning"
      >
        Allow the camera for this site in your browser's site settings, then try
        again. A scanner and finding people by name still work.
      </Notice>
    );
  }
  if (state === "unavailable" || state === "failed") {
    return (
      <Notice
        action={
          <Button onClick={() => setState("off")} size="sm" variant="ghost">
            Close
          </Button>
        }
        role="alert"
        title={
          state === "unavailable"
            ? "No camera Duna can use on this device"
            : "The camera did not start"
        }
        tone="warning"
      >
        {state === "unavailable"
          ? "Use a barcode scanner, or find the person by name."
          : "Another app may be using it. Close that app and try again, or use a scanner or a name."}
      </Notice>
    );
  }
  return (
    <div className="ci-camera">
      <video
        aria-label="Camera: hold a pass in front of it"
        className="ci-camera__video"
        muted
        playsInline
        ref={video}
      />
      <div className="ci-camera__bar">
        <span className="ci-quiet" role="status">
          {state === "starting"
            ? "Starting the camera…"
            : paused
              ? "Paused while a result is showing"
              : "Hold a pass in front of the camera"}
        </span>
        <Button onClick={stop} size="sm" variant="ghost">
          Turn camera off
        </Button>
      </div>
    </div>
  );
}
