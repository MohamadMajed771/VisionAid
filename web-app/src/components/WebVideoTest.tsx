import { useCallback, useEffect, useRef, useState } from "react";
import type { HubConnection } from "@microsoft/signalr";
import type { AnswerDto } from "../types/webrtc";
import { waitForLocalSdp } from "../services/webrtc/ice";
import { getIceServers } from "../services/webrtc/config";

interface Props { connection: HubConnection; sessionId: number; pairingId: string; onDisconnect: (pairingId: string) => Promise<void>; disconnecting: boolean; }
type NetworkStats = RTCStats & { state?: string; selected?: boolean; nominated?: boolean; localCandidateId?: string; candidateType?: string; currentRoundTripTime?: number; packetsLost?: number; bytesReceived?: number; kind?: string; mediaType?: string };

function MicrophoneIcon({ muted }: { muted: boolean }) {
  return <svg className="mic-svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={muted ? "M19 11a7 7 0 0 1-1.1 3.77L16.45 13.3A5 5 0 0 0 17 11h2Zm-7 5c.43 0 .85-.05 1.25-.16l1.65 1.65c-.6.25-1.24.41-1.9.48V21h-2v-3.08A7 7 0 0 1 5 11h2a5 5 0 0 0 5 5ZM4.27 3 21 19.73 19.73 21l-4.19-4.19-1.46-1.46L3 4.27 4.27 3ZM12 3a3 3 0 0 1 3 3v5c0 .35-.06.68-.17.99L9 6.17V6a3 3 0 0 1 3-3Z" : "M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3Zm5-3h2a7 7 0 0 1-6 6.92V21h-2v-3.08A7 7 0 0 1 5 11h2a5 5 0 0 0 10 0Z"} /></svg>;
}

export default function WebVideoTest({ connection, sessionId, pairingId, onDisconnect, disconnecting }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const audioSenderRef = useRef<RTCRtpSender | null>(null);
  const microphoneRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState("Negotiating…");
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(true);
  const [micBusy, setMicBusy] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [micError, setMicError] = useState("");
  const microphoneRequestRef = useRef(0);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const [remoteMuted, setRemoteMuted] = useState<boolean | null>(null);
  const mutedRef = useRef(true);
  const remoteMutedRef = useRef<boolean | null>(null);
  const remoteAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const remoteEverUnmutedRef = useRef(false);

  const sendMicrophoneState = useCallback((isMuted: boolean) => {
    if (dataChannelRef.current?.readyState === "open") dataChannelRef.current.send(JSON.stringify({ type: "microphone-state", muted: isMuted }));
  }, []);

  useEffect(() => {
    console.log("[WebRTC WEB] Component mounted", { sessionId, pairingId });
    return () => console.log("[WebRTC WEB] Component unmounted", { sessionId, pairingId });
  }, [sessionId, pairingId]);

  const stopMicrophone = useCallback(() => {
    microphoneRequestRef.current += 1;
    microphoneRef.current?.getTracks().forEach((track) => { track.enabled = false; track.stop(); });
    microphoneRef.current = null;
    if (audioSenderRef.current) void audioSenderRef.current.replaceTrack(null);
    setMicBusy(false); setMuted(true);
    mutedRef.current = true;
    sendMicrophoneState(true);
    console.log("[WebRTC WEB] Microphone muted", { senderHasTrack: audioSenderRef.current?.track !== null });
  }, [sendMicrophoneState]);

  useEffect(() => {
    let closed = false;
    let disconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let statsTimer: ReturnType<typeof setInterval> | null = null;
    let audioStatsLogged = false;
    let pairingReleaseStarted = false;
    console.log("[WebRTC WEB] Effect setup", { sessionId, pairingId });
    const peer = new RTCPeerConnection({ iceServers: getIceServers() });
    peerRef.current = peer;
    const remoteStream = new MediaStream();
    peer.addTransceiver("video", { direction: "recvonly" });
    const audioTransceiver = peer.addTransceiver("audio", { direction: "sendrecv" });
    audioSenderRef.current = audioTransceiver.sender;
    const controlChannel = peer.createDataChannel("visionaid-control", { ordered: true });
    dataChannelRef.current = controlChannel;
    const exchangeInitialState = () => {
      if (closed || dataChannelRef.current !== controlChannel || controlChannel.readyState !== "open") return;
      sendMicrophoneState(mutedRef.current);
      controlChannel.send(JSON.stringify({ type: "microphone-state-request" }));
    };
    controlChannel.onopen = exchangeInitialState;
    controlChannel.onmessage = (event) => {
      if (closed || dataChannelRef.current !== controlChannel || typeof event.data !== "string") return;
      try {
        const value = JSON.parse(event.data);
        if (value?.type === "microphone-state-request") sendMicrophoneState(mutedRef.current);
        if (value?.type === "microphone-state" && typeof value.muted === "boolean") {
          remoteMutedRef.current = value.muted;
          if (!value.muted) {
            remoteEverUnmutedRef.current = true;
            if (remoteAudioTrackRef.current) remoteAudioTrackRef.current.enabled = true;
          }
          setRemoteMuted(value.muted);
        }
      }
      catch { /* Ignore malformed control messages. */ }
    };
    controlChannel.onclose = () => { if (dataChannelRef.current === controlChannel) { dataChannelRef.current = null; setRemoteMuted(null); } };
    if (controlChannel.readyState === "open") exchangeInitialState();

    const close = (reason: string) => {
      if (closed) return;
      console.log("[WebRTC WEB] Closing peer", { reason, sessionId, pairingId });
      closed = true; stopMicrophone(); peer.close(); peerRef.current = null; audioSenderRef.current = null;
      controlChannel.close(); dataChannelRef.current = null; setRemoteMuted(null);
      remoteAudioTrackRef.current = null; remoteMutedRef.current = null;
      remoteEverUnmutedRef.current = false;
      setConnected(false);
      if (disconnectTimer) clearTimeout(disconnectTimer);
      if (statsTimer) clearInterval(statsTimer);
      if (videoRef.current) videoRef.current.srcObject = null;
    };
    const releaseFailedPairing = () => {
      if (closed || peerRef.current !== peer || pairingReleaseStarted) return;
      pairingReleaseStarted = true;
      void onDisconnect(pairingId).catch((error) => console.warn("[WebRTC WEB] Could not release failed pairing", error));
    };
    const fail = (error: unknown, reason: string) => { if (!closed) { console.error("[WebRTC WEB] Negotiation failed", error); setStatus(error instanceof Error ? error.message : "Media connection failed."); close(reason); } };
    peer.ontrack = (event) => {
      if (closed) return;
      if (event.track.kind === "audio") {
        remoteAudioTrackRef.current = event.track;
        event.track.enabled = remoteEverUnmutedRef.current || remoteMutedRef.current === false;
      }
      if (!remoteStream.getTracks().some((track) => track.id === event.track.id)) remoteStream.addTrack(event.track);
      const video = videoRef.current;
      if (video && video.srcObject !== remoteStream) {
        video.srcObject = remoteStream;
        void video.play().then(() => setAudioBlocked(false)).catch(() => setAudioBlocked(true));
      }
    };
    peer.onconnectionstatechange = () => {
      if (closed) return;
      console.log("[WebRTC WEB] Connection state changed", { state: peer.connectionState });
      const isConnected = peer.connectionState === "connected";
      if (isConnected && !audioStatsLogged) {
        audioStatsLogged = true;
        void peer.getStats().then((report) => report.forEach((stat) => {
          if (stat.type === "outbound-rtp" && (stat.kind === "audio" || stat.mediaType === "audio")) console.log("[WebRTC WEB] Outbound audio stats", { bytesSent: stat.bytesSent ?? 0, packetsSent: stat.packetsSent ?? 0, senderHasTrack: audioSenderRef.current?.track != null });
        })).catch(console.warn);
      }
      setConnected(isConnected); setStatus(isConnected ? "WebRTC connected" : `WebRTC ${peer.connectionState}`);
      if (isConnected && disconnectTimer) { clearTimeout(disconnectTimer); disconnectTimer = null; }
      if (isConnected && !statsTimer) statsTimer = setInterval(() => {
        if (closed || peerRef.current !== peer) return;
        void peer.getStats().then((report) => {
          let pair: NetworkStats | undefined; let local: NetworkStats | undefined; let inboundAudio: NetworkStats | undefined;
          report.forEach((rawStat) => {
            const stat = rawStat as NetworkStats;
            if (stat.type === "candidate-pair" && stat.state === "succeeded" && (stat.selected || stat.nominated)) pair = stat;
            if (stat.type === "inbound-rtp" && (stat.kind === "audio" || stat.mediaType === "audio")) inboundAudio = stat;
          });
          if (pair?.localCandidateId) local = report.get(pair.localCandidateId) as NetworkStats | undefined;
          console.log("[WebRTC WEB] Network stats " + JSON.stringify({ candidateType: local?.candidateType ?? "unknown", currentRoundTripTime: pair?.currentRoundTripTime ?? null, packetsLost: inboundAudio?.packetsLost ?? 0, audioBytesReceived: inboundAudio?.bytesReceived ?? 0, inboundAudioLevel: (inboundAudio as RTCStats & { audioLevel?: number })?.audioLevel ?? null, inboundTotalAudioEnergy: (inboundAudio as RTCStats & { totalAudioEnergy?: number })?.totalAudioEnergy ?? null, remoteMuted: remoteMutedRef.current }));
        }).catch(console.warn);
      }, 5000);
      if (!isConnected && statsTimer) { clearInterval(statsTimer); statsTimer = null; }
      if (peer.connectionState === "disconnected" && !disconnectTimer) disconnectTimer = setTimeout(() => { if (!closed && peerRef.current === peer && peer.connectionState === "disconnected") { releaseFailedPairing(); close("persistent disconnected timeout"); } }, 15000);
      if (peer.connectionState === "failed") { releaseFailedPairing(); close("failed media connection"); }
      if (peer.connectionState === "closed") close("peer connection closed");
    };
    peer.oniceconnectionstatechange = () => { if (!closed) console.log("[WebRTC WEB] ICE state changed", { state: peer.iceConnectionState }); };
    const receiveAnswer = async (answer: AnswerDto) => {
      if (closed || answer.sessionId !== sessionId || answer.pairingId !== pairingId || peer.remoteDescription) return;
      try {
        await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
        console.log("[WebRTC WEB] Remote answer applied");
        const audio = peer.getTransceivers().find((item) => item.receiver.track?.kind === "audio");
        console.log("[WebRTC WEB] Audio negotiated", { currentDirection: audio?.currentDirection });
      }
      catch (error) { if (closed || peerRef.current !== peer) return; releaseFailedPairing(); fail(error, "caught answer exception"); }
    };
    const handleEnded = (endedSessionId: number, endedPairingId: string | null) => {
      if (endedSessionId === sessionId && (!endedPairingId || endedPairingId === pairingId)) { setStatus("Media connection ended."); close("SignalR monitoring-ended event"); }
    };
    connection.on("AnswerReceived", receiveAnswer); connection.on("MonitoringEnded", handleEnded); connection.on("PeerLeft", handleEnded); connection.on("LiveMonitoringDisabled", handleEnded);
    void (async () => {
      try {
        console.log("[WebRTC WEB] Creating offer");
        const offer = await peer.createOffer();
        if (closed) return;
        await peer.setLocalDescription(offer);
        console.log("[WebRTC WEB] Local offer applied");
        const sdp = await waitForLocalSdp(peer, () => closed);
        console.log("[WebRTC WEB] ICE gathering completed");
        if (!closed) { await connection.invoke("SendOffer", { sessionId, pairingId, sdp }); console.log("[WebRTC WEB] Offer sent", { sessionId, pairingId }); }
        if (!closed) setStatus("Waiting for mobile answer…");
      } catch (error) {
        if (closed || peerRef.current !== peer) return;
        releaseFailedPairing();
        fail(error, "caught offer exception");
      }
    })();
    return () => {
      console.log("[WebRTC WEB] Effect cleanup", { sessionId, pairingId });
      connection.off("AnswerReceived", receiveAnswer); connection.off("MonitoringEnded", handleEnded); connection.off("PeerLeft", handleEnded); connection.off("LiveMonitoringDisabled", handleEnded); close("effect cleanup");
    };
  }, [connection, sessionId, pairingId, stopMicrophone, sendMicrophoneState, onDisconnect]);

  const toggleMicrophone = async () => {
    if (!connected || micBusy) return;
    if (!muted) { stopMicrophone(); return; }
    const sender = audioSenderRef.current;
    const peer = peerRef.current;
    if (!sender || !peer) return;
    const requestId = ++microphoneRequestRef.current;
    setMicBusy(true);
    setMicError("");
    let acquiredStream: MediaStream | null = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      acquiredStream = stream;
      const track = stream.getAudioTracks()[0];
      if (!track || requestId !== microphoneRequestRef.current || peerRef.current !== peer) { stream.getTracks().forEach((item) => item.stop()); return; }
      track.enabled = true;
      await sender.replaceTrack(track);
      if (requestId !== microphoneRequestRef.current || peerRef.current !== peer) { track.stop(); await sender.replaceTrack(null); return; }
      microphoneRef.current = stream; acquiredStream = null; setMuted(false);
      mutedRef.current = false;
      sendMicrophoneState(false);
      console.log("[WebRTC WEB] Microphone unmuted", { senderTrackId: sender.track?.id ?? null, senderTrackEnabled: sender.track?.enabled ?? false });
    } catch (error) {
      acquiredStream?.getTracks().forEach((track) => track.stop());
      if (requestId === microphoneRequestRef.current) setMicError(error instanceof Error ? error.message : "Microphone permission was denied.");
    } finally {
      if (requestId === microphoneRequestRef.current) setMicBusy(false);
    }
  };

  return <section className="video-monitor" aria-label="Live video controls">
    <div className="video-monitor-header"><h3>Live video</h3><span className={`status-badge ${connected ? "active" : "waiting"}`} role="status">{status}</span></div>
    <div className="video-stage">{!connected && <p className="video-placeholder">Secure media negotiation is in progress.</p>}<video ref={videoRef} autoPlay playsInline /></div>
    {audioBlocked && <p className="notice">Your browser blocked audio playback. Select Play Audio to hear the mobile user.</p>}
    {micError && <p className="notice error" role="alert">{micError}</p>}
    <p className="remote-microphone" role="status"><MicrophoneIcon muted={remoteMuted !== false} /> Mobile microphone: {remoteMuted === null ? "status unknown" : remoteMuted ? "muted" : "on"}</p>
    <div className="video-actions">
      <button disabled={!connected || micBusy} aria-label={muted ? "Turn microphone on" : "Mute microphone"} onClick={() => void toggleMicrophone()}><MicrophoneIcon muted={muted} />{micBusy ? "Starting microphone…" : muted ? "Unmute microphone" : "Mute microphone"}</button>
      {audioBlocked && <button onClick={() => void videoRef.current?.play().then(() => setAudioBlocked(false)).catch(() => undefined)}>Play Audio</button>}
      <button className="button-danger" disabled={disconnecting} onClick={() => void onDisconnect(pairingId)}>{disconnecting ? "Disconnecting…" : "Disconnect"}</button>
    </div>
  </section>;
}
