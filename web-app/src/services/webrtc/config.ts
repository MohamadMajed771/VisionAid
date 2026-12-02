export function getIceServers(): RTCIceServer[] {
  const configured = import.meta.env.VITE_WEBRTC_ICE_SERVERS?.trim();
  if (!configured) return [];
  try {
    const value = JSON.parse(configured);
    return Array.isArray(value) ? value : [];
  } catch {
    console.warn("[WebRTC WEB] Ignoring invalid VITE_WEBRTC_ICE_SERVERS JSON");
    return [];
  }
}
