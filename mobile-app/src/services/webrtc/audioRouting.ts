import { NativeModules } from "react-native";
import { setAudioModeAsync } from "expo-audio";

type WebRtcAudioRoutingModule = {
  configureVisionAidAudioRouting?: (active: boolean) => Promise<void>;
};

const nativeWebRtc = NativeModules.WebRTCModule as WebRtcAudioRoutingModule | undefined;

export async function configureLiveAudioRouting(active: boolean): Promise<void> {
  if (nativeWebRtc?.configureVisionAidAudioRouting) {
    await nativeWebRtc.configureVisionAidAudioRouting(active);
    return;
  }

  // Existing development APK fallback. The corrected APK uses the native,
  // device-aware route above so connected headsets are not overridden.
  await setAudioModeAsync({
    allowsRecording: active,
    shouldRouteThroughEarpiece: false,
    shouldPlayInBackground: false,
  });
}
