import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable } from "react-native";

import type { HubConnection } from "@microsoft/signalr";

import {
  mediaDevices,
  MediaStream,
  MediaStreamTrack,
  RTCPeerConnection,
  RTCSessionDescription,
  RTCView,
} from "react-native-webrtc";

import type { OfferDto } from "../../types/webrtc";

import { waitForLocalSdp } from "../../services/webrtc/ice";

interface Props {
  connection: HubConnection;
  sessionId: number;
  allowMicrophone: boolean;
  waitForCurrentUpload: () => Promise<void>;
}

export default function MobileVideoTest({
  connection,
  sessionId,
  allowMicrophone,
  waitForCurrentUpload,
}: Props) {
  const [streamUrl, setStreamUrl] =
    useState<string | null>(null);

  const [status, setStatus] =
    useState("Ready for video negotiation");

    const audioTrackRef =
     useRef<MediaStreamTrack | null>(null);

    const [micReady, setMicReady] =
      useState(false);

    const [muted, setMuted] =
      useState(true);

    const [connected, setConnected] =
      useState(false);

  useEffect(() => {
    let closed = false;

    let peer: RTCPeerConnection | null = null;

    let stream: MediaStream | null = null;

    function close() {
        if (audioTrackRef.current) {
          audioTrackRef.current.enabled = false;
        }

        audioTrackRef.current = null;
      closed = true;
      stream?.getTracks().forEach(track => {
        track.stop();
      });

      peer?.close();
      
      stream = null;
      peer = null;
    }

    async function receiveOffer(offer: OfferDto) {
          console.log("[WebRTC MOBILE] Offer received", {
          receivedSessionId: offer.sessionId,
          expectedSessionId: sessionId,
          closed,
          alreadyHasPeer: peer !== null,
        });
      if (
        closed ||
        offer.sessionId !== sessionId ||
        peer !== null
      ) {
        return;
      }

      try {
        setStatus("Preparing camera...");

        const pc = new RTCPeerConnection({
          iceServers: [],
        });


        pc.addEventListener("track", event => {
          if (closed) return;
            if(event.track!==null)    
          {
            console.log(
            "[WebRTC MOBILE] Remote track:",
            event.track.kind
          );
        }
        });
        peer = pc;

        // Finish the previous Expo camera operation.
        console.log("[WebRTC MOBILE] Waiting for previous upload");
        await waitForCurrentUpload();
        console.log("[WebRTC MOBILE] Previous upload finished");
        if (closed) return;


        console.log("[WebRTC MOBILE] Opening camera");

        const media = await mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: 640,
            height: 480,
            frameRate: 15,
          },
          audio: allowMicrophone,
        });

        console.log("[WebRTC MOBILE] Camera opened");
        if (closed) {
          media.getTracks().forEach(track => {
            track.stop();
          });

          return;
        }

        stream = media;
        const audioTrack =
          media.getAudioTracks()[0] ?? null;

        if (audioTrack) {
          audioTrack.enabled = false;
        }

        audioTrackRef.current = audioTrack;

        setMicReady(audioTrack !== null);
        setMuted(true);

        setStreamUrl(media.toURL());

        pc.addEventListener(
          "connectionstatechange",
          () => {

            setConnected(
              pc.connectionState === "connected"
            );

            if (closed) return;

            setStatus(pc.connectionState);

            if (
              pc.connectionState === "failed" ||
              pc.connectionState === "disconnected"
            ) {
              close();
              setStreamUrl(null);
              setStatus("Video disconnected.");
            }
          }
        );

        await pc.setRemoteDescription(
          new RTCSessionDescription({
            type: "offer",
            sdp: offer.sdp,
          })
        );

        if (closed) return;

        media.getTracks().forEach(track => {// for the tracks i created sent them to admin
          pc.addTrack(track, media);
        });

        const answer = await pc.createAnswer();

        if (closed) return;

        await pc.setLocalDescription(answer);

        const sdp = await waitForLocalSdp(
          pc,
          () => closed
        );

        if (closed) return;

        await connection.invoke("SendAnswer", {
          sessionId,
          sdp,
        });

        console.log("[WebRTC] Answer sent");

      } catch (error) {
        if (closed) return;

        close();

        setStreamUrl(null);

        setStatus(
          error instanceof Error
            ? error.message
            : "WebRTC failed."
        );

        console.error("[WebRTC]", error);
      }
    }

    function handleEnded(endedSessionId: number) {
      if (endedSessionId !== sessionId) return;

      close();
      setConnected(false);
      setMicReady(false);
      setMuted(true);
      setStreamUrl(null);
      setStatus("Monitoring ended.");
    }


    console.log(
      "[WebRTC MOBILE] Listening for offers",
      sessionId
    );
    connection.on("OfferReceived", receiveOffer);

    connection.on("MonitoringEnded", handleEnded);
    connection.on("PeerLeft", handleEnded);
    connection.on("LiveMonitoringDisabled", handleEnded);

    return () => {
      connection.off("OfferReceived", receiveOffer);

      connection.off("MonitoringEnded", handleEnded);
      connection.off("PeerLeft", handleEnded);
      connection.off("LiveMonitoringDisabled", handleEnded);

      close();
    };
  }, [connection, sessionId, waitForCurrentUpload]);

      function setMicrophoneEnabled(enabled: boolean) {
      const track = audioTrackRef.current;

      if (!track) return;

      if (enabled && !connected) return;

      track.enabled = enabled;

      setMuted(!enabled);
    }


    return (
      <View style={{ flex: 1 }}>
        {streamUrl ? (
          <RTCView
            streamURL={streamUrl}
            objectFit="cover"
            style={{
              flex: 1,
              width: "100%",
            }}
          />
        ) : (
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              alignItems: "center",
              backgroundColor: "#172033",
            }}
          >
            <Text style={{ color: "white" }}>
              Waiting for monitor video connection
            </Text>
          </View>
        )}

        <Text accessibilityLiveRegion="polite">
          {status}
        </Text>
        <Pressable
          disabled={!micReady || !connected}
          onPressIn={() => setMicrophoneEnabled(true)}
          onPressOut={() => setMicrophoneEnabled(false)}
          accessibilityRole="button"
          accessibilityLabel="Hold to talk to monitor"
          style={{
            padding: 14,
            backgroundColor: muted
              ? "#0F766E"
              : "#B42318",
            borderRadius: 10,
            opacity: micReady && connected ? 1 : 0.5,
          }}
        >
          <Text
            style={{
              color: "white",
              textAlign: "center",
              fontWeight: "bold",
            }}
          >
            {muted ? "Hold to Talk" : "Speaking..."}
          </Text>
        </Pressable>
        
        <Pressable
          disabled={!micReady || !connected}
          accessibilityRole="button"
          accessibilityLabel={muted ? "Unmute" : "Mute"}
          onPress={() => setMicrophoneEnabled(muted)}
        >
          <Text style={{ textAlign: "center", padding: 10 }}>
            {muted ? "Unmute microphone" : "Mute microphone"}
          </Text>
        </Pressable>
      </View>
    );
}