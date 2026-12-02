import * as Speech from "expo-speech";
 
type SpeechPriority = "normal" | "announcement";
type SpeechRequest = {
  answer: string;
  language: string;
  priority: SpeechPriority;
  resolve: (completed: boolean) => void;
  reject: (error: unknown) => void;
};
 
const speechQueue: SpeechRequest[] = [];
let currentSpeech: SpeechRequest | null = null;
let finishCurrentSpeech: ((completed: boolean) => void) | null = null;
 
function processSpeechQueue() {
  if (currentSpeech || speechQueue.length === 0) return;
 
  const request = speechQueue.shift()!;
  currentSpeech = request;
  let settled = false;
 
  function finish(completed: boolean) {
    if (settled) return;
    settled = true;
 
    if (currentSpeech === request) {
      currentSpeech = null;
      finishCurrentSpeech = null;
    }
 
    request.resolve(completed);
    processSpeechQueue();
  }
 
  function fail(error: unknown) {
    if (settled) return;
    settled = true;
 
    if (currentSpeech === request) {
      currentSpeech = null;
      finishCurrentSpeech = null;
    }
 
    request.reject(error);
    processSpeechQueue();
  }
 
  finishCurrentSpeech = finish;
 
  try {
    Speech.speak(request.answer, {
      language: request.language,
      rate: 0.95,
      onStart: () => console.log("[Speech] Started"),
      onDone: () => {
        console.log("[Speech] Finished");
        finish(true);
      },
      onStopped: () => {
        console.log("[Speech] Interrupted");
        finish(false);
      },
      onError: (error: Error) => {
        console.error("[Speech] Error:", error);
        fail(error);
      },
    });
  } catch (error) {
    fail(error);
  }
}
 
export function speakAnswer(
  answer: string,
  preferredLanguage?: string | null,
  priority: SpeechPriority = "normal",
): Promise<boolean> {
  const spokenAnswer = answer.trim();
  if (!spokenAnswer) return Promise.resolve(false);
 
  const language =
    preferredLanguage
      ?.trim()
      .toLowerCase()
      .replace(/_/g, "-")
      .split("-")[0] || "en";
 
  return new Promise<boolean>((resolve, reject) => {
    const request: SpeechRequest = {
      answer: spokenAnswer,
      language,
      priority,
      resolve,
      reject,
    };
 
    if (priority === "announcement") {
      const firstNormalRequest = speechQueue.findIndex(
        (queued) => queued.priority === "normal",
      );
      if (firstNormalRequest === -1) speechQueue.push(request);
      else speechQueue.splice(firstNormalRequest, 0, request);
    } else {
      speechQueue.push(request);
    }
 
    processSpeechQueue();
  });
}
 
export async function stopSpeaking(): Promise<void> {
  const queued = speechQueue.splice(0);
  queued.forEach((request) => request.resolve(false));
 
  const finish = finishCurrentSpeech;
  await Speech.stop();
 
  // Ensure the active Promise resolves even if Expo does not emit onStopped.
  finish?.(false);
}
 
 