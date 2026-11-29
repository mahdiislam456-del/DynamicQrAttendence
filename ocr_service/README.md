# Staff ID Card OCR

Install Python dependencies from this directory:

```powershell
python -m pip install -r requirements.txt
```

Install the Tesseract OCR executable separately. If it is not on `PATH`, set
`TESSERACT_CMD` to its executable path. Then run the service:

```powershell
uvicorn main:app --host 127.0.0.1 --port 8000
```

The Node server forwards ID-card images to `OCR_SERVICE_URL` (default
`http://127.0.0.1:8000`). The OCR endpoint checks for the submitted staff ID
and either the department code or its full department title. OCR runs during
teacher/Department Head registration; uploaded images are not stored. The Node
server also verifies the account password, approval state, and stored
department before issuing a JWT at sign-in.