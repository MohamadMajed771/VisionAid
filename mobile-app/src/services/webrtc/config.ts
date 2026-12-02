export function getIceServers(): any[] {
  const configured = process.env.EXPO_PUBLIC_WEBRTC_ICE_SERVERS?.trim();
  if (!configured) return [];
  try {
    const value = JSON.parse(configured);
    return Array.isArray(value) ? value : [];
  } catch {
    console.warn("[WebRTC MOBILE] Ignoring invalid EXPO_PUBLIC_WEBRTC_ICE_SERVERS JSON");
    return [];
  }
}
