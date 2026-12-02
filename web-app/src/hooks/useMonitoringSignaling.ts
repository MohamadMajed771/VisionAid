import { useCallback, useEffect, useRef, useState } from "react";
import type { HubConnection } from "@microsoft/signalr";
import { createSignalingConnection } from "../services/webrtc/signaling";

type Pairing = { sessionId: number; peerId: number; pairingId: string };
const messageOf = (error: unknown, fallback: string) => error instanceof Error ? error.message.replace(/^.*HubException: /, "") : fallback;

export function useMonitoringSignaling(token: string | null, scopeId: number | null) {
  const connectionRef = useRef<HubConnection | null>(null);
  const pairingRef = useRef<Pairing | null>(null);
  const busyRef = useRef(false);
  const [connection, setConnection] = useState<HubConnection | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [peerReady, setPeerReady] = useState(false);
  const [status, setStatus] = useState("SignalR disconnected.");

  const clearPairing = useCallback((message: string) => {
    pairingRef.current = null; setPairing(null); setPeerReady(false); setStatus(message);
  }, []);

  useEffect(() => {
    if (!token || scopeId === null) return;
    let cancelled = false;
    const hub = createSignalingConnection(token);
    const joined = (sessionId: number, peerId: number, pairingId: string) => {
      if (cancelled || sessionId <= 0 || !pairingId) return;
      const next = { sessionId, peerId, pairingId };
      pairingRef.current = next; setPairing(next); setStatus("Monitor pairing established. Preparing media…");
    };
    const peerJoined = (sessionId: number, peerId: number, pairingId: string) => {
      const current = pairingRef.current;
      if (!current || current.sessionId !== sessionId || current.pairingId !== pairingId || current.peerId !== peerId) return;
      setPeerReady(true);
    };
    const ended = (sessionId: number, pairingId: string | null) => {
      const current = pairingRef.current;
      if (!current || current.sessionId !== sessionId || (pairingId && current.pairingId !== pairingId)) return;
      clearPairing("Media connection ended.");
    };
    hub.on("MonitoringJoined", joined); hub.on("PeerJoined", peerJoined);
    hub.on("MonitoringEnded", ended); hub.on("PeerLeft", ended); hub.on("LiveMonitoringDisabled", ended);
    hub.onreconnecting(() => { if (!cancelled) { setReady(false); setConnection(null); clearPairing("SignalR reconnecting. Media was stopped."); } });
    hub.onreconnected(() => { if (!cancelled) { connectionRef.current = hub; setConnection(hub); setReady(true); setStatus("SignalR reconnected. Start a new connection when ready."); } });
    hub.onclose(() => { if (!cancelled) { connectionRef.current = null; setConnection(null); setReady(false); setBusy(false); busyRef.current = false; clearPairing("SignalR disconnected. Media was stopped."); } });
    void hub.start().then(() => {
      if (cancelled) return hub.stop();
      connectionRef.current = hub; setConnection(hub); setReady(true); setStatus("SignalR connected. Mobile availability is unknown.");
    }).catch((error) => { if (!cancelled) setStatus(messageOf(error, "Could not connect to the monitoring service.")); });
    return () => { cancelled = true; connectionRef.current = null; pairingRef.current = null; void hub.stop().catch(() => undefined); };
  }, [token, scopeId, clearPairing]);

  const join = useCallback(async (sessionId: number) => {
    const hub = connectionRef.current;
    if (!hub || busyRef.current || pairingRef.current) return;
    busyRef.current = true; setBusy(true); setStatus("Checking mobile availability…");
    try { await hub.invoke("JoinMonitoring", sessionId); }
    catch (error) { clearPairing(messageOf(error, "Could not connect. The mobile may be offline or busy.")); }
    finally { busyRef.current = false; setBusy(false); }
  }, [clearPairing]);

  const end = useCallback(async (expectedPairingId: string) => {
    const hub = connectionRef.current; const current = pairingRef.current;
    if (!hub || !current || current.pairingId !== expectedPairingId || busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      await hub.invoke("EndMonitoring", current.sessionId, current.pairingId);
      if (pairingRef.current?.pairingId === expectedPairingId) clearPairing("Media connection ended. The mobile may remain available.");
    }
    catch (error) { setStatus(messageOf(error, "Could not end monitoring cleanly.")); }
    finally { busyRef.current = false; setBusy(false); }
  }, [clearPairing]);

  return { connection, ready, busy, liveSessionId: pairing?.sessionId ?? null, pairingId: pairing?.pairingId ?? null, peerReady, status, join, end };
}
