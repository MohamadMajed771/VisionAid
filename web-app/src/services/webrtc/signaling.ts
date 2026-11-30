import {
  HubConnection,
  HubConnectionBuilder,
  LogLevel,
} from "@microsoft/signalr";

export function createSignalingConnection(
  token: string
): HubConnection {
  return new HubConnectionBuilder()
    .withUrl("/hubs/webrtc", {
      accessTokenFactory: () => token,
    })
    .configureLogging(LogLevel.Warning)
    .build();
}