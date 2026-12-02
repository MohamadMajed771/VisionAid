# VisionAid

VisionAid is a multimodal assistance platform for blind and low-vision users. An Expo Android application captures the environment, sends frames and spoken questions for analysis, speaks concise answers, and can share an authorized live WebRTC session with an administrator. A React dashboard provides authorization, monitoring, and saved-session history. ASP.NET Core coordinates identity, persistence, AI requests, and SignalR signaling; a separate FastAPI service performs GPU-oriented vision and language inference.

The Android development APK has physically demonstrated simultaneous continuous WebRTC video and native JPEG extraction/upload with frames saved by the backend. Real GPU inference has **not** been tested on the local development laptop; local work uses a simulated AI service. Microphone leakage and device-dependent loudspeaker volume remain under investigation.

## Architecture

```mermaid
flowchart LR
  M[Expo Android app] -->|JWT REST: frames, WAV questions| B[ASP.NET Core API]
  W[React admin dashboard] -->|JWT REST: users, sessions, images| B
  M <-->|SignalR SDP / pairing| H[WebRtcHub]
  W <-->|SignalR SDP / pairing| H
  M <-->|WebRTC video, audio, DataChannel| W
  B -->|multipart image/audio| A[FastAPI AI service]
  B --> DB[(MySQL)]
  B --> FS[(frame, analysis and recording files)]
  A --> V[RT-DETRv2 + UniDepth V2 Small]
  A --> O[PaddleOCR worker]
  A --> L[Whisper Small + Llama 3.2/Ollama]
  A --> P[SCRFD-2.5G face masking]
```

The four deployable areas are deliberately independent:

- `mobile-app/`: React Native 0.88, Expo SDK 58, Expo Router and TypeScript.
- `web-app/`: React 19, TypeScript and Vite administrator dashboard.
- `backend/VisionAid.Api/`: ASP.NET Core 10 Web API, SignalR, Entity Framework Core and MySQL.
- `ai-models/`: Python/FastAPI inference service and model adapters. The local `mock-ai/` service is the lightweight development substitute.

## Mobile features

The Expo application provides user registration/login with JWT persistence and centralized handling of expired or rejected authentication. Starting Assistance creates or resumes the user's active session, starts automatic frame analysis, and exposes an accessible End Session action. Home-screen voice commands support “start assistance,” “open settings,” “open monitoring requests,” and “go home.” Manual questions combine a fresh frame with a WAV recording, while automatic and manual answers use the user's English/French preference for TTS. Repeated automatic answers are suppressed. Users can review, accept, decline, and revoke administrator monitoring requests. Controls include accessibility roles, labels, hints, live-region status text, large touch targets, microphone state indicators, and spoken connection lifecycle messages.

## Main workflows

### Automatic frame analysis

`useAutomaticFrameCapture.ts` runs a sequential scheduler with exactly one automatic AI request in flight. Capture starts are separated by at least 2,500 ms. A fast response waits out the remainder of that interval; if analysis takes longer, the next capture can start immediately after completion. Frames are never queued. Failure/rejection backoff and temporary-file deletion remain active. The same scheduler calls either Expo Camera capture or `captureWebRtcFrame()`, so native WebRTC JPEG extraction and ordinary camera mode have identical rate limits.

Continuous WebRTC media and AI processing are independent: live video/audio continue flowing while the native video sink extracts frames for sequential analysis. AI rate limiting changes only JPEG capture/upload frequency, not WebRTC frame rate or media continuity.

The API endpoint is `POST /api/analyse/frame`. The backend saves the original frame, forwards image and optional WAV/question data to AI, persists analysis relationships, and returns the response used by mobile TTS. Manual questions pause automatic capture, wait for the current capture/upload, record WAV through `WavQuestionRecorder.tsx`, take a fresh image, and submit both together.

### AI pipeline

The inspected AI implementation uses:

- RT-DETRv2 for object detection.
- UniDepth V2 Small in FP32 for monocular metric depth and proximity evidence.
- PaddleOCR in a separate GPU FastAPI worker (`POST /recognize-text`).
- SCRFD-2.5G through ONNX Runtime on CPU to mask faces in returned imagery.
- faster-whisper Whisper Small on CUDA for English/French WAV transcription.
- Llama 3.2 served by Ollama for short grounded answers and alerts.

Models are loaded once and reused. `vision_analyzer.py` prints measured load, inference, total-processing, and GPU-memory values at runtime, but no committed project benchmark dataset is available; this README therefore does not invent fixed performance numbers. Model choice favors reusable open models, metric depth, multilingual speech input, privacy masking, and concise local LLM output. The implementation requires an NVIDIA/CUDA environment for its configured depth, OCR and Whisper paths, sufficient VRAM for concurrently resident models, an Ollama installation with `llama3.2`, and local model assets. See the code-level startup diagnostics for the exact hardware consumption of a target machine.

### Authorized live monitoring

Users accept or revoke administrators through the access-request API. `LiveMonitoringRegistry` enforces one active administrator pairing per live session. `WebRtcHub` uses SignalR at `/hubs/webrtc` to exchange pairing-scoped SDP Offer/Answer messages and monitoring lifecycle events. ICE configuration is shared by mobile and web; no TURN infrastructure or ICE restart is implemented.

The browser receives rear-camera video and both peers begin with no microphone track. A local Unmute obtains a microphone stream and uses `replaceTrack`; Mute disables/stops capture and replaces the sender track with `null`. A reliable DataChannel synchronizes microphone status. Pairing IDs, closed-effect checks, and peer identity guards prevent obsolete StrictMode callbacks from ending a newer connection.

On Android, the patched `react-native-webrtc` `VideoSink` extracts JPEGs without interrupting WebRTC. The patch also enables WebRTC hardware acoustic echo cancellation where supported and uses Android communication mode with loudspeaker routing. Communication-mode volume can still be quieter than media playback on some phones and requires native/APK validation before further changes.

## Backend design and data

Controllers expose authentication, users, sessions, frame analysis, administrator access, history and protected images. Services contain authentication, user/admin authorization, session lifecycle, frame/AI orchestration, monitoring registry and image authorization. `AppDbContext` maps `User`, `Admin`, `AdminAccessRequest`, `StreamSession`, `Frame`, `Question`, `AnalyzedFrame`, `Answer`, `DetectedObject`, and `OcrResult` entities. A user owns sessions; sessions own captured frames/questions; each analyzed frame links saved analysis, objects, OCR and answers while file paths refer to multimedia stored under backend uploads.

JWT bearer authentication protects user/admin operations and SignalR. Admin history and image endpoints verify authorization for the requested user/session. Controller names determine `[controller]` routes; ASP.NET routing is case-insensitive. The verified routes are:

- `POST /api/Auth/register`, `POST /api/Auth/login`
- `POST /api/Sessions`, `GET /api/Sessions/active`, `GET /api/Sessions/{id}`, `POST /api/Sessions/{id}/end`
- `POST /api/analyse/frame`
- `GET /api/Users/{id}`, `PUT /api/Users/preferred-language`
- `GET /api/users/access-requests`, `POST /api/users/access-requests/{requestId}/accept`, `POST /api/users/access-requests/{requestId}/decline`
- `DELETE /api/users/access-requests/admins/{adminId}`, `GET /api/users/access-requests/admins`
- `POST /api/admins/register`, `POST /api/admins/login`, `GET /api/admins/me`, `GET /api/admins/users`
- `POST /api/admins/access-requests`, `GET /api/admins/access-requests`
- `GET /api/admins/users/{userId}/sessions`, `GET /api/admins/users/{userId}/sessions/{sessionId}/frames`
- `GET /api/admins/users/{userId}/sessions/{sessionId}/frames/{frameId}/image`
- `GET /api/admins/users/{userId}/sessions/{sessionId}/frames/{frameId}/analyzed-image`
- `/hubs/webrtc` for live signaling

## Setup

### Backend and MySQL

Install the .NET 10 SDK and MySQL. Keep secrets in ignored development configuration or environment variables; never commit real credentials.

```json
{
  "ConnectionStrings": {
    "DefaultConnection": "Server=localhost;Port=3306;Database=visionaid;User ID=<user>;Password=<password>;"
  }
}
```

```powershell
cd backend/VisionAid.Api
dotnet restore
dotnet ef database update
dotnet run --launch-profile http
```

Development intentionally skips HTTPS redirection so a physical phone can use the LAN HTTP endpoint; non-development environments redirect to HTTPS. Configure `applicationUrl` for `http://0.0.0.0:5011` or the laptop LAN address, allow the port through the firewall, and put the same reachable address in the mobile environment. Do not run EF migration commands against a populated shared database without reviewing pending migrations.

### Mobile application

```powershell
cd mobile-app
npm install
# .env.local (ignored): EXPO_PUBLIC_API_URL=http://<laptop-lan-ip>:5011
npx expo start --dev-client
```

Expo Go cannot load the WebRTC/native JPEG modules; use a development client. `eas.json` provides development, preview and production profiles:

```powershell
$env:EAS_NO_VCS = "1"
$env:EAS_PROJECT_ROOT = (Resolve-Path ".").Path
npx eas-cli@latest build --platform android --profile development
```

Run all three commands from `mobile-app/`, in that order, in the same PowerShell terminal. The environment variables apply only to that terminal session and ensure EAS treats the mobile directory as the project/archive root without requiring VCS integration.

The repository uses Continuous Native Generation; `android/` and `ios/` are not committed. EAS uploads only the mobile project archive according to its ignore/configuration rules. Review `mobile-app/patches/react-native-webrtc+155.0.1.patch` and run `npm install` so `patch-package` applies it before building. Do not edit generated native folders as source.

### Admin dashboard

Vite proxies `/api` and the SignalR path according to `vite.config.ts` during development.

```powershell
cd web-app
npm install
npm run dev
# production verification/output
npm run build
```

### AI service

Mohamad's inspected implementation is commit `22a0bb6b14926fb16d8a4104c3188f7e2c5ff847`. It contains FastAPI entry points in `ai-models/main.py` and `ocr_server.py`, local model directories, CUDA-oriented PyTorch/Whisper/Paddle configuration, ONNX Runtime for SCRFD, and Ollama at `http://127.0.0.1:11434`. It does not contain a single complete pinned root requirements file, so reproduce the contributor's CUDA-compatible Python environment rather than guessing package versions. Typical startup after that environment and model assets are prepared is:

```powershell
python ai-models/ocr_server.py
uvicorn main:app --app-dir ai-models --host 0.0.0.0 --port 8000
```

For laptop development, start the simulated service from the repository root:

```powershell
uvicorn mock_api:app --app-dir mock-ai --host 127.0.0.1 --port 8000
```

It exposes the mock FastAPI `/analyze` endpoint on `http://127.0.0.1:8000`. The current backend does **not** define an AI URL configuration key: `Program.cs` directly sets the `IAnalysisService` `HttpClient.BaseAddress` to `http://127.0.0.1:8000/`. Therefore the mock command already matches the checked-in backend. If this becomes configurable later, document the real key when it is added rather than assuming one exists.

## Testing

```powershell
cd mobile-app
npx tsc --noEmit
npx expo lint

cd ../web-app
npm run lint
npm run build

cd ../backend/VisionAid.Api
dotnet build
```

On a physical Android device, verify login/session creation, both capture modes, a 2.5-second minimum between automatic capture starts, WAV questions, English/French TTS, access approval/revocation, WebRTC video/audio mute controls, simultaneous live JPEG uploads, End Session cleanup, and JWT expiry. Browser autoplay policy may require pressing Play Audio.

Current validation results for the stabilization changes:

- Mobile `npx tsc --noEmit`: passed.
- Lint for the modified scheduler, WebRTC component and signaling hook: passed.
- Full `npx expo lint`: still fails on existing React-compiler rules in `assistance.tsx` (`setState` inside an effect) and `WavQuestionRecorder.tsx` (reading refs during render).
- Web `npm run lint` and `npm run build`: passed.
- Backend build: passed when written to an isolated output directory. The normal output copy was blocked while the running development API held `VisionAid.Api.exe` open.
- No EAS build was launched as part of validation.

## Limitations and future work

- No TURN service, ICE restart, multi-administrator call, or iOS-native validation.
- Real GPU inference was not validated on the local laptop; committed code and teammate runtime measurements are the source of truth.
- Android communication-mode loudspeaker volume varies by device. Microphone RTP counters can include silence and do not by themselves prove speech leakage; correlate sender track/source state with browser inbound audio energy.
- The initial faint-audio observation and low Android communication-volume behavior remain unresolved. No native audio claim is made without another controlled device test and APK build.
- Uploaded media, recordings, build outputs, local model weights, credentials, and development database settings must stay out of commits.
- Future work includes controlled device audio testing, deployment-grade TURN, broader accessibility evaluation, repeatable AI benchmarks and production secret management.

## Team contributions and inspected revisions

- Ralph: Expo mobile experience, voice/TTS workflows, native WebRTC JPEG integration, administrator dashboard, live media/audio controls and stabilization.
- Chris: ASP.NET Core/MySQL backend and WebRTC signaling. Latest inspected remote commit: `1ad9af2a91ba338f65a08c71605915d8ed412b9a`.
- Mohamad: FastAPI AI pipeline, object/depth/OCR/Whisper/LLM integration, reliability checks and alerts. Latest inspected remote commit: `22a0bb6b14926fb16d8a4104c3188f7e2c5ff847`.

Refresh these hashes and re-check API contracts if teammates push additional changes.
