"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { checkInTicket, type ScanResult } from "@/app/actions/scan";
import { CameraView } from "./camera-view";
import { ScanResultPanel } from "./scan-result";

/** Next.js keeps visited pages mounted. The key gives each visit an empty scanner. */
export function TicketScanner() {
  return <Scanner key={useRouter().bfcacheId} />;
}

type Step =
  | { name: "idle"; problem?: string }
  | { name: "camera" }
  | { name: "reading" }
  /** Read, but nothing has been sent yet: that waits for the button. */
  | { name: "ready"; code: string; source: string; problem?: string }
  | { name: "done"; result: ScanResult };

function Scanner() {
  const [step, setStep] = useState<Step>({ name: "idle" });
  const [pending, startCheckIn] = useTransition();
  const uploadId = useId();
  const busy = pending || step.name === "reading";

  const readPicture = async (file: File) => {
    setStep({ name: "reading" });
    try {
      const { readQrCodes } = await import("@/lib/read-qr");
      const [code, another] = await readQrCodes(file);
      if (!code) setStep({ name: "idle", problem: "No QR code found in this picture. Try a sharper or closer one." });
      else if (another) setStep({ name: "idle", problem: "This picture shows several QR codes. Crop it to one ticket." });
      else setStep({ name: "ready", code, source: file.name });
    } catch {
      setStep({ name: "idle", problem: "This file could not be read. Use a PNG or JPEG picture." });
    }
  };

  const checkIn = (code: string, source: string) =>
    startCheckIn(async () => {
      try {
        setStep({ name: "done", result: await checkInTicket(code) });
      } catch (error) {
        // Lets a logged-out user be sent to the login page.
        unstable_rethrow(error);
        setStep({
          name: "ready",
          code,
          source,
          problem: "No answer from the server. Press again. If it then says “Already used” with a time just now, that was this scan.",
        });
      }
    });

  return (
    <div className="space-y-6">
      {step.name === "camera" && (
        <CameraView
          onCode={(code) => setStep({ name: "ready", code, source: "Camera" })}
          onProblem={(problem) => setStep({ name: "idle", problem })}
        />
      )}
      <div role="status">
        {step.name === "idle" && !step.problem && (
          <p className="rounded-xl border border-line bg-panel p-8 text-lg text-muted">Scan a ticket’s QR code to begin.</p>
        )}
        {step.name === "camera" && <p className="text-lg text-muted">Hold the QR code in front of the camera.</p>}
        {step.name === "reading" && (
          <p className="rounded-xl border border-line bg-panel p-8 text-lg text-muted">Reading the picture</p>
        )}
        {step.name === "ready" && (
          <div className="rounded-xl border border-line bg-panel p-6 sm:p-8">
            <h2 className="text-3xl font-bold">QR code read</h2>
            <p className="mt-2 text-lg break-words text-muted">{step.source}. Not checked in yet.</p>
          </div>
        )}
        {step.name === "done" && <ScanResultPanel result={step.result} />}
      </div>
      <p role="alert" className="text-bad empty:hidden">
        {"problem" in step && step.problem}
      </p>

      {step.name === "ready" && (
        <button type="button" disabled={pending} onClick={() => checkIn(step.code, step.source)} className="button min-h-16 w-full text-xl">
          {pending ? "Checking in" : "Check in"}
        </button>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {step.name === "camera" ? (
          <button type="button" onClick={() => setStep({ name: "idle" })} className="button-quiet">
            Stop camera
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => setStep({ name: "camera" })} className="button-quiet">
            Use camera
          </button>
        )}
        <label
          htmlFor={uploadId}
          className="button-quiet relative cursor-pointer has-disabled:cursor-default has-disabled:border-line has-disabled:text-muted has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus)"
        >
          Upload a picture
          <input
            id={uploadId}
            type="file"
            accept="image/*"
            disabled={busy}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Choosing the same picture again must count as a new scan.
              event.target.value = "";
              if (file) void readPicture(file);
            }}
          />
        </label>
      </div>
    </div>
  );
}
