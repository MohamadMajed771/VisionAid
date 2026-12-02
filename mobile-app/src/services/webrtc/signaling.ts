import {
  HubConnection,
  HubConnectionBuilder,
  LogLevel,
} from "@microsoft/signalr";

export function createSignalingConnection(
  token: string
): HubConnection {
  const baseUrl = (
    process.env.EXPO_PUBLIC_API_URL ?? ""
  ).replace(/\/+$/, "");

  if (!baseUrl) {
    throw new Error("Backend URL is missing.");
  }

  return new HubConnectionBuilder()
    .withUrl(`${baseUrl}/hubs/webrtc`, {
      accessTokenFactory: () => token,
    })
    .withAutomaticReconnect([0, 2000, 5000, 10000])
    .configureLogging(LogLevel.Warning)
    .build();
}
