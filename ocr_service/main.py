import io
import os
import re

import pytesseract
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

app = FastAPI()

MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_IMAGE_PIXELS = 25_000_000
ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}
DEPARTMENT_TITLES = {
    "CSE": "Computer Science Engineering",
    "SWE": "Software Engineering",
    "EEE": "Electrical Electronic Engineering",
    "DS": "Data Science",
    "BA": "Business Administration",
    "ECO": "Economics",
    "ENG": "English",
    "JMS": "Journalism Media Studies",
    "LAW": "Law Justice",
}

if os.getenv("TESSERACT_CMD"):
    pytesseract.pytesseract.tesseract_cmd = os.environ["TESSERACT_CMD"]


def compact_text(value: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", value.upper())


def department_is_present(department: str, extracted_text: str) -> bool:
    if re.search(rf"(?<![A-Z0-9]){re.escape(department)}(?![A-Z0-9])", extracted_text):
        return True
    return compact_text(DEPARTMENT_TITLES[department]) in compact_text(extracted_text)


@app.post("/verify-staff-id")
async def verify_staff_id(
    selected_dept: str = Form(...),
    staff_id: str = Form(None),
    id_card: UploadFile = File(...),
):
    department = selected_dept.strip().upper()
    identity = (staff_id or '').strip()
    if department not in DEPARTMENT_TITLES:
        raise HTTPException(status_code=400, detail="Select a valid university department.")
    if id_card.content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(status_code=400, detail="Upload a JPEG, PNG, or WebP ID card image.")

    contents = await id_card.read(MAX_IMAGE_BYTES + 1)
    if not contents or len(contents) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="ID card image must be smaller than 5 MB.")

    try:
        with Image.open(io.BytesIO(contents)) as source:
            if source.width * source.height > MAX_IMAGE_PIXELS:
                raise HTTPException(status_code=400, detail="ID card image dimensions are too large.")
            image = ImageOps.exif_transpose(source).convert("RGB")
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise HTTPException(status_code=400, detail="The uploaded file is not a valid image.") from error

    try:
        extracted_text = pytesseract.image_to_string(image, config="--psm 6", timeout=12).upper()
    except pytesseract.TesseractNotFoundError as error:
        raise HTTPException(status_code=503, detail="Tesseract OCR is not installed or configured.") from error
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail="ID card OCR timed out.") from error
    except pytesseract.TesseractError as error:
        raise HTTPException(status_code=400, detail="Could not read text from the ID card.") from error

    if not department_is_present(department, extracted_text):
        raise HTTPException(status_code=400, detail=f"Verification failed: ID card does not show the {department} department.")
    if identity and compact_text(identity) not in compact_text(extracted_text):
        raise HTTPException(status_code=400, detail="Verification failed: Staff ID was not detected on the ID card.")

    return {
        "status": "SUCCESS",
        "message": "ID Card Verified Successfully",
        "verified_department": department,
    }