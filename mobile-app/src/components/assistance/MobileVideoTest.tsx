import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import type { HubConnection } from "@microsoft/signalr";
import { mediaDevices, MediaStream, RTCPeerConnection, RTCSessionDescription, RTCView } from "react-native-webrtc";
import type { OfferDto } from "../../types/webrtc";
import { waitForLocalSdp } from "../../services/webrtc/ice";
import { setActiveWebRtcVideoTrack } from "../../services/webrtc/frameCapture";
import { getIceServers } from "../../services/webrtc/config";
import { configureLiveAudioRouting } from "../../services/webrtc/audioRouting";

interface Props {
  connection: HubConnection;
  sessionId: number;
  pairingId: string;
  waitForCurrentCapture: () => Promise<void>;
  onCameraReadyChange: (ready: boolean) => void;
  offer: OfferDto | null;
  onNegotiationFailed: (pairingId: string) => Promise<void>;
  onMediaConnected: (pairingId: string) => void;
}

export default function MobileVideoTest({ connection, sessionId, pairingId, waitForCurrentCapture, onCameraReadyChange, offer, onNegotiationFailed, onMediaConnected }: Props) {
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [status, setStatus] = useState("Waiting for secure media offer…");
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(true);
  const [micBusy, setMicBusy] = useState(false);
  const [micError, setMicError] = useState("");
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const audioSenderRef = useRef<any>(null);
  const microphoneRef = useRef<MediaStream | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const microphoneRequestRef = useRef(0);
  const dataChannelRef = useRef<ReturnType<RTCPeerConnection["createDataChannel"]> | null>(null);
  const [remoteMuted, setRemoteMuted] = useState<boolean | null>(null);
  const mutedRef = useRef(true);
  const remoteMutedRef = useRef<boolean | null>(null);
  const remoteAudioTrackRef = useRef<any>(null);
  const remoteEverUnmutedRef = useRef(false);

  const sendMicrophoneState = useCallback((isMuted: boolean) => {
    const channel = dataChannelRef.current;
    if (channel?.readyState === "open") channel.send(JSON.stringify({ type: "microphone-state", muted: isMuted }));
  }, []);

  useEffect(() => {
    console.log("[WebRTC MOBILE] Component mounted", { sessionId, pairingId });
    return () => console.log("[WebRTC MOBILE] Component unmounted", { sessionId, pairingId });
  }, [sessionId, pairingId]);

  const stopMicrophone = useCallback(() => {
    microphoneRequestRef.current += 1;
    microphoneRef.current?.getTracks().forEach((track) => { track.enabled = false; track.stop(); });
    microphoneRef.current = null;
    if (audioSenderRef.current) void audioSenderRef.current.replaceTrack(null).catch(console.warn);
    setMicBusy(false);
    mutedRef.current = true;
    setMuted(true);
    sendMicrophoneState(true);
    console.log("[WebRTC MOBILE] Microphone muted");
  }, [sendMicrophoneState]);

  useEffect(() => {
    let closed = false;
    let disconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let statsTimer: ReturnType<typeof setInterval> | null = null;
    let audioStatsLogged = false;
    console.log("[WebRTC MOBILE] Effect setup", { sessionId, pairingId, hasOffer: offer !== null });
    void configureLiveAudioRouting(true).catch(console.warn);
    const close = (reason: string) => {
      if (closed) return;
      console.log("[WebRTC MOBILE] Closing peer", { reason, sessionId, pairingId });
      closed = true;
      stopMicrophone();
      onCameraReadyChange(false);
      setActiveWebRtcVideoTrack(null);
      videoStreamRef.current?.getTracks().forEach((track) => track.stop());
      videoStreamRef.current = null;
      peerRef.current?.close();
      peerRef.current = null;
      audioSenderRef.current = null;
      dataChannelRef.current?.close();
      dataChannelRef.current = null;
      remoteAudioTrackRef.current = null;
      remoteMutedRef.current = null;
      remoteEverUnmutedRef.current = false;
      setRemoteMuted(null);
      setConnected(false);
      setStreamUrl(null);
      if (disconnectTimer) clearTimeout(disconnectTimer);
      if (statsTimer) clearInterval(statsTimer);
    };

    const receiveOffer = async (offer: OfferDto) => {
      if (closed || offer.sessionId !== sessionId || offer.pairingId !== pairingId || peerRef.current) return;
      console.log("[WebRTC MOBILE] Offer received", { sessionId: offer.sessionId, pairingId: offer.pairingId });
      try {
        setStatus("Preparing rear camera…");
        await waitForCurrentCapture();
        console.log("[WebRTC MOBILE] Previous physical capture completed");
        if (closed) return;
        await new Promise<void>((resolve) => setTimeout(resolve, 250));
        if (closed) return;

        const peer = new RTCPeerConnection({ iceServers: getIceServers() });
        peerRef.current = peer;
        peer.addEventListener("datachannel", ((event: any) => {
          const channel = event.channel;
          if (channel.label !== "visionaid-control" || closed) { channel.close(); return; }
          dataChannelRef.current = channel;
          const exchangeInitialState = () => {
            if (closed || dataChannelRef.current !== channel || channel.readyState !== "open") return;
            sendMicrophoneState(mutedRef.current);
            channel.send(JSON.stringify({ type: "microphone-state-request" }));
          };
          channel.addEventListener("open", exchangeInitialState);
          channel.addEventListener("message", (message: any) => {
            if (closed || dataChannelRef.current !== channel || typeof message.data !== "string") return;
            try {
              const value = JSON.parse(message.data);
              if (value?.type === "microphone-state-request") sendMicrophoneState(mutedRef.current);
              if (value?.type === "microphone-state" && typeof value.muted === "boolean") {
                remoteMutedRef.current = value.muted;
                if (!value.muted) {
                  remoteEverUnmutedRef.current = true;
                  if (remoteAudioTrackRef.current) remoteAudioTrackRef.current.enabled = true;
                }
                setRemoteMuted(value.muted);
              }
            } catch { /* Ignore malformed control messages. */ }
          });
          channel.addEventListener("close", () => { if (dataChannelRef.current === channel) { dataChannelRef.current = null; setRemoteMuted(null); } });
          if (channel.readyState === "open") exchangeInitialState();
        }) as any);
        peer.addEventListener("track", ((event: any) => {
          if (closed || event.track?.kind !== "audio") return;
          remoteAudioTrackRef.current = event.track;
          event.track.enabled = remoteEverUnmutedRef.current || remoteMutedRef.current === false;
        }) as any);
        peer.addEventListener("connectionstatechange", () => {
          if (closed) return;
          console.log("[WebRTC MOBILE] Connection state changed", { state: peer.connectionState });
          const active = peer.connectionState === "connected";
          if (active) onMediaConnected(pairingId);
          if (active && !audioStatsLogged) {
            audioStatsLogged = true;
            void peer.getStats().then((report: any) => report.forEach((stat: any) => {
              if (stat.type === "outbound-rtp" && (stat.kind === "audio" || stat.mediaType === "audio")) console.log("[WebRTC MOBILE] Outbound audio stats", { bytesSent: stat.bytesSent ?? 0, packetsSent: stat.packetsSent ?? 0, senderHasTrack: audioSenderRef.current?.track != null });
            })).catch(console.warn);
          }
          setConnected(active);
          setStatus(active ? "Live media connected" : `Media ${peer.connectionState}`);
          if (active && disconnectTimer) { clearTimeout(disconnectTimer); disconnectTimer = null; }
          if (active && !statsTimer) statsTimer = setInterval(() => {
            if (closed || peerRef.current !== peer) return;
            void peer.getStats().then((report: any) => {
              let pair: any; let local: any; let inboundAudio: any; let outboundAudio: any; let audioSource: any;
              report.forEach((stat: any) => {
                if (stat.type === "candidate-pair" && stat.state === "succeeded" && (stat.selected || stat.nominated)) pair = stat;
                if (stat.type === "inbound-rtp" && (stat.kind === "audio" || stat.mediaType === "audio")) inboundAudio = stat;
                if (stat.type === "outbound-rtp" && (stat.kind === "audio" || stat.mediaType === "audio")) outboundAudio = stat;
                if (stat.type === "media-source" && stat.kind === "audio") audioSource = stat;
              });
              if (pair?.localCandidateId) local = report.get(pair.localCandidateId);
              console.log("[WebRTC MOBILE] Network stats " + JSON.stringify({ candidateType: local?.candidateType ?? "unknown", currentRoundTripTime: pair?.currentRoundTripTime ?? null, packetsLost: inboundAudio?.packetsLost ?? 0, audioBytesReceived: inboundAudio?.bytesReceived ?? 0, audioBytesSent: outboundAudio?.bytesSent ?? 0, audioPacketsSent: outboundAudio?.packetsSent ?? 0, senderHasTrack: audioSenderRef.current?.track != null, senderTrackEnabled: audioSenderRef.current?.track?.enabled ?? false, senderTrackReadyState: audioSenderRef.current?.track?.readyState ?? "none", sourceAudioLevel: audioSource?.audioLevel ?? null, sourceTotalAudioEnergy: audioSource?.totalAudioEnergy ?? null, remoteMuted: remoteMutedRef.current }));
            }).catch(console.warn);
          }, 5000);
          if (!active && statsTimer) { clearInterval(statsTimer); statsTimer = null; }
          if (peer.connectionState === "disconnected" && !disconnectTimer) disconnectTimer = setTimeout(() => { if (!closed && peerRef.current === peer && peer.connectionState === "disconnected") { void onNegotiationFailed(pairingId); close("persistent disconnected timeout"); } }, 15000);
          if (peer.connectionState === "failed") { void onNegotiationFailed(pairingId); close("failed media connection"); }
          if (peer.connectionState === "closed") close("peer connection closed");
        });
        peer.addEventListener("iceconnectionstatechange", () => { if (!closed) console.log("[WebRTC MOBILE] ICE state changed", { state: peer.iceConnectionState }); });

        await peer.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: offer.sdp }));
        console.log("[WebRTC MOBILE] Remote description applied");
        const audioTransceiver = (peer.getTransceivers() as any[]).find((item) => item.receiver?.track?.kind === "audio");
        if (!audioTransceiver) throw new Error("The negotiated audio sender is unavailable.");
        if (audioTransceiver.direction !== "sendrecv") audioTransceiver.direction = "sendrecv";
        audioSenderRef.current = audioTransceiver.sender;
        await audioTransceiver.sender.replaceTrack(null);
        if (closed) return;
        console.log("[WebRTC MOBILE] Audio direction configured", { direction: audioTransceiver.direction, senderHasTrack: audioTransceiver.sender.track != null });
        console.log("[WebRTC MOBILE] Outgoing audio senders initialized", { senders: (peer.getSenders() as any[]).filter((sender) => sender.track?.kind === "audio" || sender === audioTransceiver.sender).map((sender) => ({ hasTrack: sender.track != null, trackEnabled: sender.track?.enabled ?? false })) });

        console.log("[WebRTC MOBILE] getUserMedia started");
        let media: MediaStream;
        try {
          media = await mediaDevices.getUserMedia({ video: { facingMode: "environment", width: 640, height: 480, frameRate: 15 }, audio: false });
          const unexpectedAudioTracks = media.getAudioTracks();
          unexpectedAudioTracks.forEach((track) => { track.enabled = false; track.stop(); });
          console.log("[WebRTC MOBILE] getUserMedia completed", { videoTracks: media.getVideoTracks().length, audioTracks: unexpectedAudioTracks.length });
        } catch (cameraError) {
          console.error("[WebRTC MOBILE] getUserMedia failed", cameraError);
          throw cameraError;
        }
        if (closed) { media.getTracks().forEach((track) => track.stop()); return; }
        const videoTrack = media.getVideoTracks()[0];
        if (!videoTrack) { media.getTracks().forEach((track) => track.stop()); throw new Error("Rear camera track is unavailable."); }

        videoStreamRef.current = media;
        setActiveWebRtcVideoTrack(videoTrack.id);
        setStreamUrl(media.toURL());
        peer.addTrack(videoTrack, media);
        console.log("[WebRTC MOBILE] Camera track added", { trackId: videoTrack.id });
        onCameraReadyChange(true);

        const answer = await peer.createAnswer();
        console.log("[WebRTC MOBILE] Answer created");
        await peer.setLocalDescription(answer);
        console.log("[WebRTC MOBILE] Local description applied");
        console.log("[WebRTC MOBILE] Audio negotiated", { currentDirection: audioTransceiver.currentDirection });
        const sdp = await waitForLocalSdp(peer, () => closed);
        console.log("[WebRTC MOBILE] ICE gathering completed");
        if (!closed) { await connection.invoke("SendAnswer", { sessionId, pairingId, sdp }); console.log("[WebRTC MOBILE] Answer sent", { sessionId, pairingId }); }
      } catch (error) {
        if (closed) return;
        console.error("[WebRTC MOBILE] Negotiation failed", error);
        setStatus(error instanceof Error ? error.message : "Media connection failed.");
        void onNegotiationFailed(pairingId);
        close("caught negotiation exception");
      }
    };

    const handleEnded = (endedSessionId: number, endedPairingId: string | null) => {
      if (endedSessionId === sessionId && (!endedPairingId || endedPairingId === pairingId)) { setStatus("Monitor left."); close("SignalR monitoring-ended event"); }
    };
    connection.on("MonitoringEnded", handleEnded);
    connection.on("PeerLeft", handleEnded);
    connection.on("LiveMonitoringDisabled", handleEnded);
    const queuedOffer = offer;
    if (queuedOffer) void receiveOffer(queuedOffer);
    return () => {
      console.log("[WebRTC MOBILE] Effect cleanup", { sessionId, pairingId });
      connection.off("MonitoringEnded", handleEnded);
      connection.off("PeerLeft", handleEnded);
      connection.off("LiveMonitoringDisabled", handleEnded);
      close("effect cleanup");
      void configureLiveAudioRouting(false).catch(console.warn);
    };
  }, [connection, sessionId, pairingId, waitForCurrentCapture, onCameraReadyChange, stopMicrophone, offer, onNegotiationFailed, onMediaConnected, sendMicrophoneState]);

  async function toggleMicrophone() {
    if (!connected || micBusy) return;
    if (!muted) { stopMicrophone(); setStatus("Microphone muted"); return; }
    const sender = audioSenderRef.current;
    const peer = peerRef.current;
    if (!sender || !peer) return;
    const requestId = ++microphoneRequestRef.current;
    setMicBusy(true);
    setMicError("");
    setStatus("Requesting microphone permission…");
    let acquiredMedia: MediaStream | null = null;
    try {
      const media = await mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } as any });
      acquiredMedia = media;
      const track = media.getAudioTracks()[0];
      if (!track || requestId !== microphoneRequestRef.current || peerRef.current !== peer) {
        media.getTracks().forEach((item) => item.stop());
        return;
      }
      track.enabled = true;
      await sender.replaceTrack(track);
      if (requestId !== microphoneRequestRef.current || peerRef.current !== peer) {
        track.stop();
        await sender.replaceTrack(null);
        return;
      }
      microphoneRef.current = media;
      acquiredMedia = null;
      mutedRef.current = false;
      setMuted(false);
      sendMicrophoneState(false);
      setStatus("Microphone on");
      console.log("[WebRTC MOBILE] Microphone unmuted");
    } catch (error) {
      acquiredMedia?.getTracks().forEach((track) => track.stop());
      if (requestId === microphoneRequestRef.current) setMicError(error instanceof Error ? error.message : "Microphone permission was denied.");
    } finally {
      if (requestId === microphoneRequestRef.current) setMicBusy(false);
    }
  }

  return <View>
    <View style={styles.preview}>{streamUrl ? <RTCView streamURL={streamUrl} objectFit="cover" style={styles.video} /> : <Text style={styles.placeholder}>Waiting for the monitor media connection</Text>}</View>
    <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>
    {micError ? <Text style={styles.error} accessibilityRole="alert">{micError}</Text> : null}
    <View style={styles.toolbar}>
      <Pressable disabled={!connected || micBusy} accessibilityRole="button" accessibilityLabel={muted ? "Turn microphone on" : "Mute microphone"} accessibilityHint="Controls only your microphone for the live monitoring call" accessibilityState={{ disabled: !connected || micBusy, busy: micBusy, selected: !muted }} onPress={() => void toggleMicrophone()} style={[styles.micButton, !muted && styles.micButtonActive, (!connected || micBusy) && styles.disabled]}>
        {micBusy ? <Text style={styles.micIcon} aria-hidden>…</Text> : <SymbolView name={muted ? "mic.slash.fill" : "mic.fill"} fallback={<Text style={styles.iconFallback}>{muted ? "MIC OFF" : "MIC"}</Text>} type="monochrome" weight="bold" size={32} tintColor="white" style={styles.symbol} />}
      </Pressable>
      <Text style={styles.micLabel}>{micBusy ? "Starting microphone…" : muted ? "Microphone off" : "Microphone on"}</Text>
      <Text style={styles.remoteMic}>Administrator microphone: {remoteMuted === null ? "unknown" : remoteMuted ? "muted" : "on"}</Text>
    </View>
    {!connected && <Text style={styles.hint}>The microphone becomes available after the secure media connection is ready.</Text>}
  </View>;
}

const styles = StyleSheet.create({
  preview: { height: 340, backgroundColor: "#172033", borderRadius: 16, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  video: { width: "100%", height: "100%" }, placeholder: { color: "white", padding: 20, textAlign: "center" },
  status: { padding: 10, textAlign: "center" }, error: { color: "#B42318", textAlign: "center", padding: 8 },
  toolbar: { alignItems: "center", gap: 10, marginTop: 16, padding: 16, borderRadius: 14, backgroundColor: "#FFFFFF" },
  micButton: { width: 72, height: 72, borderRadius: 36, backgroundColor: "#475569", alignItems: "center", justifyContent: "center" },
  micButtonActive: { backgroundColor: "#0F766E" }, micIcon: { fontSize: 28 }, micLabel: { color: "#17375E", fontWeight: "600" },
  disabled: { opacity: 0.5 }, hint: { padding: 8, textAlign: "center", color: "#475569" }, remoteMic: { color: "#475569", fontSize: 15 }, symbol: { width: 32, height: 32 }, iconFallback: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
});
