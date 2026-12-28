"use client";

import { useEffect, useEffectEvent, useRef } from "react";

const PAUSE_MS = 150;

const PROBLEMS: Record<string, string> = {
  NotAllowedError: "The browser may not use the camera. Allow it in the address bar, or upload a picture.",
  NotFoundError: "No camera found. Upload a picture instead.",
  NotReadableError: "Another window or program is using the camera. Close it there, or upload a picture.",
};

/** Shows the webcam and reports the first QR code it sees. The camera turns off when this unmounts. */
export function CameraView({ onCode, onProblem }: { onCode: (code: string) => void; onProblem: (message: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const reportCode = useEffectEvent(onCode);
  const reportProblem = useEffectEvent(onProblem);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    const turnOff = () => stream?.getTracks().forEach((track) => track.stop());

    const scan = async () => {
      // Missing on addresses that are neither https nor localhost.
      if (!("mediaDevices" in navigator)) throw new Error("no camera access");
      const [{ readQrCodes }, opened] = await Promise.all([
        import("@/lib/read-qr"),
        navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } }).then((granted) => {
          stream = granted;
          // The page may have moved on while the browser asked for permission.
          if (!active) turnOff();
          return granted;
        }),
      ]);
      const element = video.current;
      if (!active || !element) return;
      element.srcObject = opened;
      await element.play();
      while (active) {
        const codes = await readQrCodes(element);
        if (active && codes.length === 1 && codes[0]) {
          reportCode(codes[0]);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      }
    };

    scan().catch((error: unknown) => {
      turnOff();
      if (active) {
        reportProblem((error instanceof Error && PROBLEMS[error.name]) || "The camera did not start. Upload a picture instead.");
      }
    });
    return () => {
      active = false;
      turnOff();
    };
  }, []);

  return (
    <video ref={video} muted playsInline aria-label="Camera picture" className="aspect-video w-full rounded-xl border border-line bg-black object-cover" />
  );
}
