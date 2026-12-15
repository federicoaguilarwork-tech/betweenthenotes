import sys
from pathlib import Path

# Make the backend folder importable from the api folder
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from main import app 