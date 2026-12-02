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
    .withAutomaticReconnect([0, 2000, 5000, 10000])
    .configureLogging(LogLevel.Warning)
    .build();
}
