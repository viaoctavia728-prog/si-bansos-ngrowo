import os
from pathlib import Path


DEFAULT_UPLOAD_DIR = Path(__file__).resolve().parents[2] / "uploads"
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIRECTORY", str(DEFAULT_UPLOAD_DIR)))
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_HOUSE_IMAGE_BYTES = 2 * 1024 * 1024  # Maksimal 2 MB untuk foto rumah
