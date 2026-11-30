import { useEffect, useRef, useState } from "react";

import type { HubConnection } from "@microsoft/signalr";

import type { AnswerDto } from "../types/webrtc";

import { waitForLocalSdp } from "../services/webrtc/ice";

interface Props {
  connection: HubConnection;
  sessionId: number;
}

export default function WebVideoTest({
  connection,
  sessionId,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);

  const [started, setStarted] = useState(false);

  const [status, setStatus] =
    useState("Ready to start video");


  const audioTrackRef =
    useRef<MediaStreamTrack | null>(null);
  
  const [micReady, setMicReady] =
    useState(false);
  
  const [muted, setMuted] =
    useState(true);
  
  const [connected, setConnected] =
    useState(false);
  
  const [allowMicrophone, setAllowMicrophone] =
    useState(false);
    
  useEffect(() => {
    if (!started) return;

    console.log("[WebRTC WEB] Negotiation started");

    let closed = false;

    const peer = new RTCPeerConnection({
      iceServers: [],
    });

    let localAudio: MediaStream | null = null;

    const remoteStream = new MediaStream();

    function close() {
      if (audioTrackRef.current) {
      audioTrackRef.current.enabled = false;
    }

    localAudio?.getTracks().forEach(track => {
      track.stop();
    });

    audioTrackRef.current = null;
    localAudio = null;
      closed = true;

      peer.close();

      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }

    function fail(error: unknown) {
      if (closed) return;

      close();

      setStatus(
        error instanceof Error
          ? error.message
          : "WebRTC failed."
      );

      console.error("[WebRTC]", error);
    }

    // The website receives video without
    // sending its own camera.
    peer.addTransceiver("video", {
      direction: "recvonly",
    });

    peer.ontrack = event => {
      if (closed || !videoRef.current) return;

      const alreadyAdded = remoteStream
        .getTracks()
        .some(track => track.id === event.track.id);

      if (!alreadyAdded) {
        remoteStream.addTrack(event.track);
      }
    
      if (videoRef.current.srcObject !== remoteStream) {
        videoRef.current.srcObject = remoteStream;
      }
    
      console.log(
        "[WebRTC WEB] Remote track:",
        event.track.kind
      );
    };

    peer.onconnectionstatechange = () => {
      if (closed) return;
      setConnected(
        peer.connectionState === "connected"
      );
      setStatus(peer.connectionState);

      if (
        peer.connectionState === "failed" ||
        peer.connectionState === "disconnected"
      ) {
        close();

        setStatus("Video disconnected.");
      }
    };

    async function receiveAnswer(answer: AnswerDto) {
      if (
        closed ||
        answer.sessionId !== sessionId
      ) {
        return;
      }

      try {
        await peer.setRemoteDescription({
          type: "answer",
          sdp: answer.sdp,
        });

        console.log("[WebRTC] Answer received");

      } catch (error) {
        fail(error);
      }
    }

    function handleEnded(endedSessionId: number) {
      if (endedSessionId !== sessionId) return;

      close();
      setStatus("Monitoring ended.");
    }

    connection.on("AnswerReceived", receiveAnswer);

    connection.on("MonitoringEnded", handleEnded);
    connection.on("PeerLeft", handleEnded);

   async function sendOffer() {
      try {

        if (allowMicrophone) {
          localAudio =
            await navigator.mediaDevices.getUserMedia({
              video: false,
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
          
          if (closed) {
            localAudio.getTracks().forEach(track => track.stop());
            return;
          }
        
          const track = localAudio.getAudioTracks()[0];
        
          if (!track) {
            throw new Error("Microphone track not found.");
          }
        
          track.enabled = false;
        
          audioTrackRef.current = track;
        
          peer.addTrack(track, localAudio);
        
          setMicReady(true);
          setMuted(true);
        
        } else {
          peer.addTransceiver("audio", {
            direction: "recvonly",
          });
        }
        setStatus("Creating offer...");

        console.log("[WebRTC WEB] Creating offer");

        const offer = await peer.createOffer();

        if (closed) return;

        console.log("[WebRTC WEB] Offer created");

        await peer.setLocalDescription(offer);

        console.log("[WebRTC WEB] Local description set");

        setStatus("Gathering ICE candidates...");

        const sdp = await waitForLocalSdp(
          peer,
          () => closed
        );

        if (closed) return;

        console.log("[WebRTC WEB] ICE gathering complete");

        setStatus("Sending offer...");

        await connection.invoke("SendOffer", {
          sessionId,
          sdp,
        });

        console.log("[WebRTC WEB] Offer sent");

        if (!closed) {
          setStatus("Waiting for mobile answer...");
        }

      } catch (error) {
        fail(error);
      }
    }

    void sendOffer();

    return () => {
      connection.off("AnswerReceived", receiveAnswer);

      connection.off("MonitoringEnded", handleEnded);
      connection.off("PeerLeft", handleEnded);

      close();
    };
    }, [started, connection, sessionId]);

  function setMicrophoneEnabled(enabled: boolean) {
    const track = audioTrackRef.current;

    if (!track) return;

    if (enabled && !connected) return;

    track.enabled = enabled;
    setMuted(!enabled);
  }
  return (
    <div>
      <p role="status">{status}</p>

      <label>
        <input
          type="checkbox"
          checked={allowMicrophone}
          disabled={started}
          onChange={event =>
            setAllowMicrophone(event.target.checked)
          }
        />
        Allow my microphone during this connection
      </label>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          width: "100%",
          maxHeight: "480px",
          backgroundColor: "#172033",
          borderRadius: "12px",
        }}
      />

      <button
        disabled={started}
        onClick={() => setStarted(true)}
      >
        Start Video Test
      </button>

      <button
        disabled={!micReady || !connected}
        onClick={() => setMicrophoneEnabled(muted)}
      >
        {muted ? "Unmute microphone" : "Mute microphone"}
      </button>
            
      <button
        disabled={!connected}
        onClick={() => {
          void videoRef.current?.play().catch(console.warn);
        }}
      >
        Play video and audio
      </button>
    </div>
  );
}