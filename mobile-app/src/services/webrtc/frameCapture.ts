import { NativeModules, Platform } from "react-native";

type NativeWebRtcModule = {
  captureLocalVideoTrackFrame(trackId: string, quality: number, timeoutMs: number): Promise<string>;
};

let activeTrackId: string | null = null;

export function setActiveWebRtcVideoTrack(trackId: string | null) {
  activeTrackId = trackId;
}

export async function captureWebRtcFrame(): Promise<string> {
  if (Platform.OS !== "android") throw new Error("Live AI frame capture is currently available on Android only.");
  if (!activeTrackId) throw new Error("The live camera track is not ready yet.");
  const nativeModule = NativeModules.WebRTCModule as NativeWebRtcModule | undefined;
  if (!nativeModule?.captureLocalVideoTrackFrame) throw new Error("This development build does not include WebRTC JPEG extraction. Rebuild the Android app.");
  return nativeModule.captureLocalVideoTrackFrame(activeTrackId, 70, 3000);
}
