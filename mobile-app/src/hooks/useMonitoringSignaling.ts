import { useCallback, useEffect, useRef, useState } from "react";
import type { HubConnection } from "@microsoft/signalr";
import { createSignalingConnection } from "../services/webrtc/signaling";
import type { OfferDto } from "../types/webrtc";
import { notifyAuthenticationFailure } from "../services/api/client";

type Pairing = { sessionId: number; peerId: number; pairingId: string };
const messageOf = (error: unknown, fallback: string) => error instanceof Error ? error.message.replace(/^.*HubException: /, "") : fallback;

export function useMonitoringSignaling(token: string | null, sessionId: number | null) {
  const connectionRef = useRef<HubConnection | null>(null);
  const authorizedRef = useRef(true);
  const suspendedRef = useRef(false);
  const sessionRef = useRef<number | null>(null);
  const pairingRef = useRef<Pairing | null>(null);
  const busyRef = useRef(false);
  const [connection, setConnection] = useState<HubConnection | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [peerReady, setPeerReady] = useState(false);
  const [pendingOffer, setPendingOffer] = useState<OfferDto | null>(null);
  const [status, setStatus] = useState("Live sharing is off.");
  const [reconnectKey, setReconnectKey] = useState(0);

  const clearPairing = useCallback((message: string) => {
    pairingRef.current = null; setPairing(null); setPendingOffer(null); setPeerReady(false); setStatus(message);
  }, []);

  useEffect(() => {
    if (!token || sessionId === null) {
      connectionRef.current = null;
      pairingRef.current = null;
      return;
    }
    if (sessionRef.current !== sessionId) {
      sessionRef.current = sessionId;
      authorizedRef.current = true;
      suspendedRef.current = false;
    }
    let cancelled = false;
    const startupStartedAt = Date.now();
    const hub = createSignalingConnection(token);
    const availabilityRegistered = (registeredSessionId: number) => {
      if (registeredSessionId === sessionId) {
        console.log("[Monitoring MOBILE] AvailabilityRegistered", { elapsedMs: Date.now() - startupStartedAt, sessionId });
        setAvailable(true); setStatus("Live sharing available. Waiting for an authorized monitor.");
      }
    };
    const joined = (joinedSessionId: number) => { if (joinedSessionId === sessionId) setAvailable(true); };
    const peerJoined = (joinedSessionId: number, peerId: number, pairingId: string) => {
      if (joinedSessionId !== sessionId || !pairingId) return;
      const next = { sessionId: joinedSessionId, peerId, pairingId };
      pairingRef.current = next; setPairing(next); setPeerReady(true); setStatus("An authorized monitor joined. Connecting media…");
    };
    const ended = (endedSessionId: number, pairingId: string | null) => {
      const current = pairingRef.current;
      if (endedSessionId !== sessionId || (current && pairingId && current.pairingId !== pairingId)) return;
      clearPairing(authorizedRef.current ? "Monitor left. Live sharing is still available." : "Live sharing ended.");
    };
    const disabled = (disabledSessionId: number) => { if (disabledSessionId === sessionId) { if (!suspendedRef.current) authorizedRef.current = false; setAvailable(false); clearPairing(suspendedRef.current ? "Live sharing is temporarily paused." : "Live sharing is off."); } };
    const offerReceived = (offer: OfferDto) => {
      if (offer.sessionId === sessionId && offer.pairingId) {
        console.log("[Monitoring MOBILE] Offer buffered", { sessionId: offer.sessionId, pairingId: offer.pairingId });
        setPendingOffer((current) => current?.pairingId === offer.pairingId && current.sdp === offer.sdp ? current : offer);
      }
    };
    hub.on("AvailabilityRegistered", availabilityRegistered); hub.on("MonitoringJoined", joined); hub.on("PeerJoined", peerJoined);
    hub.on("MonitoringEnded", ended); hub.on("PeerLeft", ended); hub.on("LiveMonitoringDisabled", disabled); hub.on("AvailabilityRemoved", disabled); hub.on("AssistanceEnded", disabled); hub.on("OfferReceived", offerReceived);
    hub.onreconnecting(() => { if (!cancelled) { setReady(false); setConnection(null); setAvailable(false); clearPairing("Monitoring connection lost. Media stopped."); } });
    hub.onreconnected(() => {
      if (cancelled) return;
      connectionRef.current = hub; setConnection(hub); setReady(true); setStatus("Monitoring service reconnected.");
      if (authorizedRef.current) void hub.invoke("RegisterAvailability", sessionId).catch((error) => { setAvailable(false); setStatus(messageOf(error, "Could not restore live availability.")); });
    });
    hub.onclose((error) => { if (!cancelled) { if (/401|unauthori[sz]ed|token.*expir/i.test(error?.message ?? "")) notifyAuthenticationFailure(); connectionRef.current = null; setConnection(null); setReady(false); setAvailable(false); setBusy(false); busyRef.current = false; clearPairing("Monitoring service disconnected. Media stopped."); } });
    console.log("[Monitoring MOBILE] SignalR startup started", { sessionId });
    void hub.start().then(() => {
      if (cancelled) return hub.stop();
      console.log("[Monitoring MOBILE] SignalR startup completed", { elapsedMs: Date.now() - startupStartedAt, sessionId });
      connectionRef.current = hub; setConnection(hub); setReady(true); setStatus("Registering mobile availability…");
      if (authorizedRef.current) {
        console.log("[Monitoring MOBILE] RegisterAvailability invoked", { elapsedMs: Date.now() - startupStartedAt, sessionId });
        void hub.invoke("RegisterAvailability", sessionId).catch((error) => { setAvailable(false); setStatus(messageOf(error, "Could not register mobile availability.")); });
      }
    }).catch((error) => { if (!cancelled) { if (/401|unauthori[sz]ed|token.*expir/i.test(error instanceof Error ? error.message : "")) notifyAuthenticationFailure(); setStatus(messageOf(error, "Could not connect to the monitoring service.")); } });
    return () => {
      cancelled = true; connectionRef.current = null; pairingRef.current = null;
      setConnection(null); setReady(false); setAvailable(false); setPairing(null); setPendingOffer(null); setPeerReady(false);
      void hub.stop().catch(() => undefined);
    };
  }, [token, sessionId, clearPairing, reconnectKey]);

  const recover = useCallback(async (expectedPairingId: string) => {
    const hub = connectionRef.current;
    if (pairingRef.current?.pairingId !== expectedPairingId) return;
    clearPairing("Media connection failed. Restoring monitoring availability…");
    if (hub) await hub.stop().catch(() => undefined);
    if (authorizedRef.current) setReconnectKey((value) => value + 1);
  }, [clearPairing]);

  const end = useCallback(async () => {
    const hub = connectionRef.current;
    suspendedRef.current = false; authorizedRef.current = false; setAvailable(false);
    if (!hub || sessionId === null || busyRef.current) { clearPairing("Live sharing is off."); return; }
    busyRef.current = true; setBusy(true);
    try { await hub.invoke("DisableLiveMonitoring", sessionId); clearPairing("Live sharing is off."); }
    catch (error) { clearPairing(messageOf(error, "Could not disable live sharing cleanly.")); }
    finally { busyRef.current = false; setBusy(false); }
  }, [sessionId, clearPairing]);

  const suspend = useCallback(async () => {
    const hub = connectionRef.current;
    suspendedRef.current = true;
    setAvailable(false);
    if (!hub || sessionId === null || !authorizedRef.current) return;
    try { await hub.invoke("DisableLiveMonitoring", sessionId); }
    catch (error) { setStatus(messageOf(error, "Could not temporarily suspend live sharing.")); }
  }, [sessionId]);

  const resume = useCallback(async () => {
    const hub = connectionRef.current;
    if (!hub || sessionId === null || !authorizedRef.current) return;
    suspendedRef.current = false;
    try { await hub.invoke("RegisterAvailability", sessionId); }
    catch (error) { setAvailable(false); setStatus(messageOf(error, "Could not restore live availability.")); }
  }, [sessionId]);

  return { connection, ready, available, busy, liveSessionId: pairing?.sessionId ?? null, pairingId: pairing?.pairingId ?? null, peerId: pairing?.peerId ?? null, peerReady, pendingOffer, status, suspend, resume, recover, end };
}
