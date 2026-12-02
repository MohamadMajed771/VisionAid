
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Alert,
} from "react-native";

import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
} from "expo-audio";

import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useAuth } from "../../contexts/AuthContext";
import { speakAnswer, stopSpeaking } from "../../services/audio/tts";

export default function HomeScreen() {
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("Voice commands are ready.");

  useEffect(() => () => { ExpoSpeechRecognitionModule.abort(); }, []);

  useSpeechRecognitionEvent("start", () => { setListening(true); setVoiceStatus("Listening for one command…"); });
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("error", (event) => { setListening(false); setVoiceStatus(event.message || "Voice recognition failed. Please try again."); });
  useSpeechRecognitionEvent("result", (event) => {
    if (!event.isFinal) return;
    const command = event.results[0]?.transcript?.trim().toLowerCase() ?? "";
    setVoiceStatus(command ? `Heard: ${command}` : "No command was heard.");
    ExpoSpeechRecognitionModule.stop();
    if (command.includes("start assistance")) { void speakAnswer("Starting assistance.", "en"); void startAssistance(); }
    else if (command.includes("open settings")) { void speakAnswer("Opening settings.", "en"); router.push("/settings"); }
    else if (command.includes("open monitoring requests")) { void speakAnswer("Opening monitoring requests.", "en"); router.push("/monitoring-requests"); }
    else if (command.includes("go home")) { void speakAnswer("You are already home.", "en"); router.replace("/home"); }
    else { void speakAnswer("Command not recognized. Try start assistance, open settings, or open monitoring requests.", "en"); }
  });

  async function startVoiceCommand() {
    await stopSpeaking();
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) { setVoiceStatus("Microphone and speech recognition permission are required."); return; }
    ExpoSpeechRecognitionModule.start({ lang: "en-US", interimResults: false, continuous: false, maxAlternatives: 1 });
  }
  async function startAssistance() {
    try {
      ExpoSpeechRecognitionModule.abort();
      let permission =
        await getRecordingPermissionsAsync();

      if (!permission.granted) {
        permission =
          await requestRecordingPermissionsAsync();
      }

      if (!permission.granted) {
        Alert.alert(
          "Permission required",
          "Please allow microphone access in Settings."
        );

        return;
      }

      console.log("[Home] Microphone permission granted");

      router.push("/assistance");

    } catch (err) {
      Alert.alert(
        "Error",
        err instanceof Error
          ? err.message
          : "Could not start Assistance."
      );
    }
  }
  const { user, logout } = useAuth();

  return (
    <View style={styles.container}>
      <Text style={styles.title}>VisionAid</Text>

      <Text style={styles.welcome}>
        Welcome, {user?.name}
      </Text>

      <Text style={styles.description}>
        Your visual assistance application.
      </Text>

      <Pressable style={styles.voiceButton} disabled={listening} onPress={() => void startVoiceCommand()} accessibilityRole="button" accessibilityLabel={listening ? "Listening for voice command" : "Start voice command"}>
        <Text style={styles.buttonText}>{listening ? "Listening…" : "Voice Command"}</Text>
      </Pressable>
      <Text style={styles.voiceStatus} accessibilityLiveRegion="polite">{voiceStatus}</Text>

      <Pressable
        style={styles.startButton}
        onPress={() => void startAssistance()}
        accessibilityRole="button"
        accessibilityLabel="Start Assistance"
      >
        <Text style={styles.buttonText}>
          Start Assistance
        </Text>
      </Pressable>
      <Pressable
      onPress={() => router.push("/monitoring-requests")}
        style={styles.monitorButton}
        accessibilityRole="button"
        accessibilityLabel="Monitoring Requests"
      >
        <Text style={styles.buttonText}>
          Monitoring Requests
        </Text>
      </Pressable>

      <Pressable
        style={styles.settingsButton}
        onPress={() => router.push("/settings")}
        accessibilityRole="button"
        accessibilityLabel="Settings"
      >
        <Text style={styles.buttonText}>
          Settings
        </Text>
      </Pressable>

      <Pressable
        style={styles.logoutButton}
        onPress={logout}
        accessibilityRole="button" 
        accessibilityLabel="Logout"
      >
        <Text style={styles.logoutText}>
          Logout
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
    monitorButton: {
  backgroundColor: "#0F766E",
  padding: 22,
  borderRadius: 14,
  alignItems: "center",
},
  container: {
    flex: 1,
    justifyContent: "center",
    padding: 24,
    backgroundColor: "#F4F7FB",
    gap: 20,
  },
  title: {
    fontSize: 36,
    fontWeight: "bold",
    color: "#17375E",
    textAlign: "center",
  },
  welcome: {
    fontSize: 24,
    fontWeight: "600",
    textAlign: "center",
  },
  description: {
    fontSize: 18,
    textAlign: "center",
    color: "#475569",
  },
  startButton: {
    backgroundColor: "#175CD3",
    padding: 22,
    borderRadius: 14,
    alignItems: "center",
  },
  voiceButton: { backgroundColor: "#7C3AED", padding: 18, borderRadius: 14, alignItems: "center" },
  voiceStatus: { color: "#475569", textAlign: "center", fontSize: 16 },
  buttonText: {
    color: "white",
    fontSize: 22,
    fontWeight: "bold",
  },
  logoutButton: {
    padding: 15,
    alignItems: "center",
  },
  logoutText: {
    color: "#B42318",
    fontSize: 17,
  },
  settingsButton: {
    backgroundColor: "#475569",
    padding: 22,
    borderRadius: 14,
    alignItems: "center",
  },
});
