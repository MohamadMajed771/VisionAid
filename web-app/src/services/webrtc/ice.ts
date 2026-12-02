interface PeerDescription {
  iceGatheringState: string;

  localDescription: {
    sdp?: string | null;
  } | null;
}

export async function waitForLocalSdp(
  peer: PeerDescription,
  isClosed: () => boolean
): Promise<string> {
  const deadline = Date.now() + 10000;

  while (
    peer.iceGatheringState !== "complete"
  ) {
    if (isClosed()) {
      throw new Error("Connection closed.");
    }

    if (Date.now() >= deadline) {
      throw new Error("ICE gathering timed out.");
    }

    await new Promise<void>(resolve =>
      setTimeout(resolve, 100)
    );
  }

  if (isClosed()) {
    throw new Error("Connection closed.");
  }

  const sdp = peer.localDescription?.sdp;

  if (!sdp) {
    throw new Error("Local SDP is missing.");
  }

  return sdp;
}