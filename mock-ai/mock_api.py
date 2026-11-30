
import io
import json
import zipfile

from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import Response
from starlette.datastructures import UploadFile
from PIL import Image, ImageDraw

app = FastAPI(title="VisionAid Mock AI")


@app.get("/")
def home():
    return {"message": "Mock AI running"}


@app.post("/analyze")
async def analyze(request: Request):
    form = await request.form()

    language = form.get("language", "en")
    audio_file = form.get("audio")

    print("Language received:", language)

    if isinstance(audio_file, UploadFile):
        print("Audio received:", audio_file.filename)
        print("Audio content type:", audio_file.content_type)
        print("Audio size:", audio_file.size, "bytes")
    else:
        print("No audio received")
    image_file = next(
        (
            value for value in form.values()
            if isinstance(value, UploadFile)
            and value.content_type in ("image/jpeg", "image/png")
        ),
        None
    )

    if image_file is None:
        raise HTTPException(400, "Image is missing")

    raw_image = await image_file.read()

    if len(raw_image) > 10 * 1024 * 1024:
        raise HTTPException(413, "Image is too large")

    try:
        image = Image.open(io.BytesIO(raw_image)).convert("RGB")
    except Exception:
        raise HTTPException(400, "Invalid image")

    # Annotate the test image without pretending to detect objects.
    draw = ImageDraw.Draw(image)
    draw.text((10, 10), "MOCK AI - TEST ONLY", fill="red")

    annotated = io.BytesIO()
    image.save(annotated, format="JPEG")

    analysis = {
        "image": image_file.filename,
        "imageWidth": image.width,
        "imageHeight": image.height,
        "depthModel": "mock",
        "depthPrecision": "mock",
        "detectedObjects": [],
        "ocrResults": [],
        "question": "Development test question",
        "answer": (
            "This is a simulated VisionAid response. "
            "Real image analysis is not enabled."
        ),
        "language": "en"
    }

    output = io.BytesIO()

    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr(
            "annotated.jpg",
            annotated.getvalue()
        )
        archive.writestr(
            "analysis.json",
            json.dumps(analysis)
        )

    return Response(
        content=output.getvalue(),
        media_type="application/zip"
    )
