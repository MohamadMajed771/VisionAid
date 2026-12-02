import { useCallback, useEffect, useRef, useState } from "react";
import { File } from "expo-file-system";
import type { FrameAnalysisResponse } from "../types/frame";
import { framesApi } from "../services/api/frames";

interface Options {
  sessionId: number | null;
  token: string | null;
  enabled: boolean;
  captureFrame: () => Promise<string>;
  captureIntervalMs?: number;
}

const FAILURE_BACKOFF_MS = 5000;
const REJECTION_BACKOFF_MS = 2500;

export function useAutomaticFrameCapture({ sessionId, token, enabled, captureFrame, captureIntervalMs = 2500 }: Options) {
  const [frameCount, setFrameCount] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [lastResponse, setLastResponse] = useState<FrameAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const pausedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const operationsRef = useRef(new Set<Promise<void>>());
  const captureBusyRef = useRef(false);
  const captureCompletionRef = useRef<Promise<void> | null>(null);
  const sequenceRef = useRef(0);
  const newestAcceptedSequenceRef = useRef(0);

  const pause = useCallback(() => {
    pausedRef.current = true;
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  }, []);
  const waitForCurrentUpload = useCallback(async () => { await Promise.allSettled([...operationsRef.current]); }, []);
  const waitForCurrentCapture = useCallback(async () => { if (captureCompletionRef.current) await captureCompletionRef.current; }, []);
  const retry = useCallback(() => { setError(null); setRetryKey((value) => value + 1); }, []);

  useEffect(() => {
    if (!enabled || !sessionId || !token) return;
    const activeSessionId = sessionId;
    const activeToken = token;
    let cancelled = false;
    let consecutiveFailures = 0;
    let consecutiveRejections = 0;
    pausedRef.current = false;

    const schedule = (delay: number) => {
      if (cancelled || pausedRef.current) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => { timerRef.current = null; void attemptCapture(); }, delay);
    };

    async function attemptCapture() {
      if (cancelled || pausedRef.current) return;
      if (captureBusyRef.current || operationsRef.current.size > 0) {
        schedule(captureIntervalMs);
         return; }
      const captureStartedAt = Date.now();
      captureBusyRef.current = true;
      let finishCapture!: () => void;
      captureCompletionRef.current = new Promise<void>((resolve) => { finishCapture = resolve; });
      const sequence = ++sequenceRef.current;
      let imageUri: string | null = null;
      try { imageUri = await captureFrame(); }
      catch (err) {
        consecutiveFailures += 1;
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not capture a frame.");
        schedule(FAILURE_BACKOFF_MS);
        return;
      } finally {
        captureBusyRef.current = false;
        finishCapture();
        captureCompletionRef.current = null;
      }
      if (cancelled || pausedRef.current) { if (imageUri) { try { new File(imageUri).delete(); } catch {} } return; }
      const capturedUri = imageUri;
      const operation = (async () => {
        try {
          const result = await framesApi.upload(activeSessionId, capturedUri, activeToken);
          if (cancelled || pausedRef.current) return;
          if (result === null) { consecutiveRejections += 1; setError(null); return; }
          if (result.sessionId !== activeSessionId || sequence < newestAcceptedSequenceRef.current) return;
          newestAcceptedSequenceRef.current = sequence;
          consecutiveFailures = 0; consecutiveRejections = 0;
          setFrameCount((count) => count + 1); setLastResponse(result); setError(null);
        } catch (err) {
          consecutiveFailures += 1;
          if (!cancelled && !pausedRef.current) setError(err instanceof Error ? err.message : "Frame analysis failed.");
        } finally {
          try { const file = new File(capturedUri); if (file.exists) file.delete(); } catch (cleanupError) { if (__DEV__) console.warn("[Capture] Temporary image cleanup failed", cleanupError); }
        }
      })();
      operationsRef.current.add(operation); setUploading(true);
      operation.finally(() => { operationsRef.current.delete(operation); setUploading(operationsRef.current.size > 0); });
      await operation;
      const minimumIntervalRemaining = Math.max(0, captureIntervalMs - (Date.now() - captureStartedAt));
      const backoff = consecutiveFailures > 0
        ? FAILURE_BACKOFF_MS
        : consecutiveRejections > 1
          ? REJECTION_BACKOFF_MS
          : minimumIntervalRemaining;
      schedule(Math.max(minimumIntervalRemaining, backoff));
    }

    void attemptCapture();
    return () => { cancelled = true; pausedRef.current = true; if (timerRef.current) clearTimeout(timerRef.current); timerRef.current = null; };
  }, [enabled, sessionId, token, captureFrame, captureIntervalMs, retryKey]);

  return { frameCount, uploading, lastAnswer: lastResponse?.answer ?? null, lastResponse, error, pause, retry, waitForCurrentUpload, waitForCurrentCapture };
}
