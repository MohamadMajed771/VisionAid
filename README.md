# VisionAid

VisionAid is an AI-assisted visual awareness prototype for people who are blind or have low vision. It analyzes camera frames to identify objects, estimate their distance, and read visible text. Users can ask questions such as “What’s in front of me?” or “What does the sign say?” The system uses the available frame analysis to answer in English or French.

Developed for the **Multimedia Databases & Image Processing** course at **Antonine University**.

## Features

- **Object detection and distance estimation** — Identifies objects and estimates their distance from a single camera image.
- **Text recognition** — Reads visible text such as signs and labels.
- **Scene questions** — Accepts typed or spoken questions and generates short answers from the detected objects, distance estimates, and recognized text.
- **Automatic alerts** — Can flag nearby obstacles or important text such as `STOP`, `EXIT`, and `DANGER`.
- **Image quality checks** — Can skip unreliable frames during passive monitoring and communicates uncertainty when a user asks a question about an unclear frame.
- **Face masking** — Detects and masks faces in the annotated output image for privacy.
- **Session records** — The backend manages users and sessions and stores frame analysis records, including detected objects, OCR results, questions, and answers.

## How it works

1. A client submits a camera frame to the ASP.NET Core backend. The request can also include a question or an audio recording.
2. The backend forwards the frame and available inputs to the FastAPI inference service.
3. The inference service checks the image, detects objects, estimates depth, and calls a separate PaddleOCR service to read text. Faster Whisper transcribes audio when a recording is supplied.
4. The service builds a response from the available evidence. Llama 3.2 runs locally through Ollama and can generate answers to questions or phrase alerts.
5. The inference service returns an `analysis.zip` containing `analysis.json` and `annotated.jpg` when it produces a result. The backend processes that result and associates it with the session.

## Models

| Model | Role |
| --- | --- |
| RT-DETRv2 | Detects objects and provides labels, confidence scores, and bounding boxes. |
| UniDepth V2 Small | Estimates metric depth from one RGB image. VisionAid uses the depth map to estimate distances to detected objects. |
| PaddleOCR | Detects and recognizes text through a separate Python service. |
| Faster Whisper Small | Transcribes spoken questions. |
| Llama 3.2 via Ollama | Generates short answers and alert descriptions from the available analysis. |
| SCRFD | Locates faces for masking in the annotated output. |

The `/analyze` endpoint supports **English and French** for scene assistance. The separate `/transcribe-audio` endpoint supports **English, French, and Arabic**.

## Repository layout

| Directory | Contents |
| --- | --- |
| `ai-models/` | FastAPI inference service, PaddleOCR service, model integrations, alert logic, and face masking. |
| `backend/VisionAid.Api/` | ASP.NET Core API with authentication, session management, frame uploads, and MySQL persistence through Entity Framework Core. |
| `mobile-app/` | React Native and Expo client. The `ralph` branch contains the login, registration, and camera assistance prototype. |
| `website/` | Placeholder for the web client in the documented branch. |
| `docs/` | Project documentation directory. |

The setup below targets the `mohamad` branch, which contains the inference service and backend code used in this guide.

## Local setup

### 1. Clone the repository

```powershell
git clone --branch mohamad https://github.com/MohamadMajed771/VisionAid.git
cd VisionAid
```

### 2. Prepare Python and the models

The development setup uses Python 3.11 and an NVIDIA GPU. The checked-in Faster Whisper configuration uses CUDA with FP16, and the PaddleOCR service is configured for GPU use.

Prepare two Python environments:

- **Inference environment** — Install FastAPI, Uvicorn, `python-multipart`, CUDA-enabled PyTorch and torchvision, Transformers, safetensors, Faster Whisper, OpenCV, Pillow, NumPy, Requests, and ONNX Runtime. See `ai-models/unidepth-source/requirements.txt` for UniDepth dependencies.
- **OCR environment** — Install FastAPI, Uvicorn, `python-multipart`, PaddleOCR, and a GPU build of PaddlePaddle compatible with your CUDA setup.

Place the model files in the paths expected by the code:

| Model | Expected location |
| --- | --- |
| RT-DETRv2 Transformers checkpoint | `ai-models/rtdetr-v2/`, alongside the existing model and processor configuration files |
| UniDepth V2 Small checkpoint | `ai-models/unidepth-source/weights/unidepth_v2_small.safetensors` |
| Faster Whisper Small model directory | `ai-models/whisper-models/` |
| SCRFD ONNX checkpoint | `ai-models/face-models/scrfd_2.5g.onnx` |

Install and start Ollama, then pull the response model:

```powershell
ollama pull llama3.2
```

### 3. Start the Python services

Open two terminals in `ai-models/`, each with the corresponding environment activated.

**OCR environment**

```powershell
python -m uvicorn ocr_server:app --host 127.0.0.1 --port 8001
```

**Inference environment**

```powershell
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

The inference API is documented at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs). The OCR health endpoint is available at [http://127.0.0.1:8001/health](http://127.0.0.1:8001/health).

### 4. Start the ASP.NET Core backend

Install the **.NET 10 SDK** and set up a **MySQL** database. Configure `ConnectionStrings:DefaultConnection`, `Jwt:Key`, `Jwt:Issuer`, and `Jwt:Audience` through local development configuration or environment variables. Keep database credentials and JWT secrets out of Git.

From `backend/VisionAid.Api/`, apply the included Entity Framework Core migration using a compatible `dotnet-ef` tool, then start the backend:

```powershell
dotnet ef database update
dotnet run
```

The backend calls the inference service at `http://127.0.0.1:8000/`. Its authenticated frame upload endpoint is `POST /api/sessions/{sessionId}/frames`.

## Try the inference API

Use an image with a clearly visible object or sign:

```powershell
curl.exe --fail-with-body -X POST http://127.0.0.1:8000/analyze `
  -F "image=@sample.jpg" `
  -F "question=What is in front of me?" `
  -F "language=en" `
  -o analysis.zip
```

Open `analysis.json` inside the ZIP to inspect the detected objects, estimated distances, OCR results, and generated answer. Open `annotated.jpg` to review the visual output. During passive analysis, the service can return `204 No Content` when a frame is skipped.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Check the inference service. |
| `POST` | `/analyze` | Analyze a multipart `image` with optional `audio` or `question` and a `language` value. |
| `POST` | `/analyze-image` | Analyze an image submitted in the multipart `file` field. |
| `POST` | `/transcribe-audio` | Transcribe audio submitted in the multipart `file` field. |

## Limitations

VisionAid is a course prototype. Object detections, OCR results, and distances are estimates that can be affected by motion blur, lighting, occlusion, and camera angle. Treat alerts as supplementary information and continue to rely on a cane, guide dog, or other established mobility aid.
