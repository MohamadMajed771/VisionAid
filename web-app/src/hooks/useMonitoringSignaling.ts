import { useEffect, useRef, useState } from "react";

import type { HubConnection } from "@microsoft/signalr";

import {
  createSignalingConnection,
} from "../services/webrtc/signaling";

export function useMonitoringSignaling(
  token: string | null,
  scopeId: number | null
) {
  const connectionRef =
    useRef<HubConnection | null>(null);

  const sessionRef = useRef<number | null>(null);
  const busyRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const [liveSessionId, setLiveSessionId] =
    useState<number | null>(null);

  const [peerReady, setPeerReady] =
    useState(false);

  const [status, setStatus] = useState("");

  useEffect(() => {
    setReady(false);
    setBusy(false);
    setLiveSessionId(null);
    setPeerReady(false);
    setStatus("");

    sessionRef.current = null;
    busyRef.current = false;

    if (!token || scopeId === null) return;

    let cancelled = false;

    const connection =
      createSignalingConnection(token);

    function clearPairing(message: string) {
      if (cancelled) return;

      sessionRef.current = null;

      setLiveSessionId(null);
      setPeerReady(false);
      setStatus(message);
    }

    connection.on(
      "LiveMonitoringEnabled",
      (sessionId: number, adminId: number) => {
        console.log("[SignalR] Live monitoring enabled", {
          sessionId,
          adminId,
        });
      }
    );

    connection.on(
      "MonitoringJoined",
      (sessionId: number) => {
        console.log("[SignalR] Monitoring joined", sessionId);
      }
    );

    connection.on(
      "MonitoringLeft",
      (sessionId: number) => {
        console.log("[SignalR] Monitoring left", sessionId);
      }
    );
    connection.on("PeerJoined", () => {
      if (cancelled || sessionRef.current === null) {
        return;
      }

      setPeerReady(true);

      console.log("[SignalR] Peer joined");
    });

    connection.on("PeerLeft", (sessionId: number) => {
      if (sessionRef.current !== sessionId) return;

      clearPairing("The other participant disconnected.");
    });

    connection.on(
      "MonitoringEnded",
      (sessionId: number) => {
        if (sessionRef.current !== sessionId) return;

        clearPairing("Live monitoring ended.");
      }
    );

    connection.on(
      "LiveMonitoringDisabled",
      (sessionId: number) => {
        if (sessionRef.current !== sessionId) return;

        clearPairing("Live monitoring disabled.");
      }
    );

    connection.onclose(() => {
      if (cancelled) return;

      connectionRef.current = null;

      busyRef.current = false;

      setReady(false);
      setBusy(false);

      clearPairing("SignalR disconnected.");
    });

    connection.start()
      .then(async () => {
        if (cancelled) {
          await connection.stop();
          return;
        }

        connectionRef.current = connection;

        setReady(true);
        setStatus("SignalR connected.");

        console.log("[SignalR] Connected");
      })
      .catch(error => {
        if (!cancelled) {
          setStatus("SignalR connection failed.");
          console.error("[SignalR]", error);
        }
      });

    return () => {
      cancelled = true;

      connectionRef.current = null;
      sessionRef.current = null;

      void connection.stop().catch(console.warn);
    };
  }, [token, scopeId]);

  async function join(
    sessionId: number,
    adminId?: number
  ) {
    const connection = connectionRef.current;

    if (
      !connection ||
      busyRef.current ||
      sessionRef.current !== null
    ) {
      return;
    }

    busyRef.current = true;
    sessionRef.current = sessionId;

    setBusy(true);
    setPeerReady(false);
    setStatus("Joining monitoring...");

    let consentEnabled = false;

    try {
      // Mobile only: explicitly authorize the monitor.
      if (adminId !== undefined) {
        await connection.invoke(
          "EnableLiveMonitoring",
          sessionId,
          adminId
        );

        consentEnabled = true;
      }

      if (connectionRef.current !== connection) {
        return;
      }

      // Both mobile and web join the pairing.
      await connection.invoke(
        "JoinMonitoring",
        sessionId
      );

      if (
        connectionRef.current !== connection ||
        sessionRef.current !== sessionId
      ) {
        return;
      }

      setLiveSessionId(sessionId);

      setStatus("Joined live monitoring.");

      console.log(
        "[SignalR] Joined session",
        sessionId
      );

    } catch (error) {
      if (consentEnabled) {
        try {
          await connection.invoke(
            "DisableLiveMonitoring",
            sessionId
          );
        } catch {
          await connection.stop().catch(console.warn);
        }
      }

      if (connectionRef.current === connection) {
        sessionRef.current = null;

        setLiveSessionId(null);
        setPeerReady(false);

        setStatus(
          error instanceof Error
            ? error.message
            : "Could not join monitoring."
        );
      }

    } finally {
      if (connectionRef.current === connection) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  async function end(disableConsent = false) {
    const connection = connectionRef.current;
    const sessionId = sessionRef.current;

    if (
      !connection ||
      sessionId === null ||
      busyRef.current
    ) {
      return;
    }

    busyRef.current = true;
    setBusy(true);

    try {
      await connection.invoke(
        disableConsent
          ? "DisableLiveMonitoring"
          : "EndMonitoring",
        sessionId
      );

      if (connectionRef.current !== connection) {
        return;
      }

      sessionRef.current = null;

      setLiveSessionId(null);
      setPeerReady(false);
      setStatus("Live monitoring ended.");

    } catch (error) {
      console.error("[SignalR]", error);

      await connection.stop().catch(console.warn);

    } finally {
      if (connectionRef.current === connection) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

 
  return {
      connection: ready ? connectionRef.current : null,
      ready,
      busy,
      liveSessionId,
      peerReady,
      status,
      join,
      end,
    };
}