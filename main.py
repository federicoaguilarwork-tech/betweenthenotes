
import hashlib
import hmac
import os
import re
import secrets
import time
from collections import defaultdict
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field


# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
FRONTEND = BASE_DIR.parent / "frontend"

# Always load .env from the backend folder
load_dotenv(BASE_DIR / ".env")

SUPABASE_URL = (
    os.environ["SUPABASE_URL"]
    .strip()
    .strip('"')
    .strip("'")
    .rstrip("/")
    .removesuffix("/rest/v1")
    .rstrip("/")
)

SERVICE_KEY = (
    os.environ["SUPABASE_SERVICE_KEY"]
    .strip()
    .strip('"')
    .strip("'")
)

REST_URL = f"{SUPABASE_URL}/rest/v1/posts"

HEADERS = {
    "apikey": SERVICE_KEY,
    "Authorization": f"Bearer {SERVICE_KEY}",
    "Content-Type": "application/json",
}

print("USING REST_URL:", REST_URL)

# Rate limits
POST_LIMIT = 5
POST_WINDOW = 600

REPORT_LIMIT = 20
REPORT_WINDOW = 600

LIKE_LIMIT = 60
LIKE_WINDOW = 600

HIDE_AT_REPORTS = 3

TRACK_URL_RE = re.compile(
    r"open\.spotify\.com/(?:intl-[a-z]+/)?track/([A-Za-z0-9]{22})"
)

UUID_RE = re.compile(r"^[0-9a-fA-F-]{36}$")

PUBLIC_FIELDS = (
    "id,track_id,message,display_name,"
    "is_anonymous,created_at,likes"
)

hits: dict[str, list[float]] = defaultdict(list)

http = httpx.AsyncClient(timeout=10)

app = FastAPI(title="Between the Notes")


# --------------------------------------------------
# MODELS
# --------------------------------------------------

class NewPost(BaseModel):
    track_url: str = Field(max_length=200)
    message: str = Field(max_length=500)
    name: str | None = Field(default=None, max_length=40)
    anonymous: bool = False


# --------------------------------------------------
# HELPERS
# --------------------------------------------------

def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")

    if forwarded:
        return forwarded.split(",")[0].strip()

    return request.client.host if request.client else "unknown"


def rate_limit(key: str, limit: int, window: int, message: str):
    now = time.time()

    recent = [
        t for t in hits[key]
        if now - t < window
    ]

    if len(recent) >= limit:
        hits[key] = recent
        raise HTTPException(429, message)

    recent.append(now)
    hits[key] = recent


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


# --------------------------------------------------
# SUPABASE CONNECTION
# --------------------------------------------------

async def supa(method: str, params=None, json=None, prefer=None):
    headers = dict(HEADERS)

    if prefer:
        headers["Prefer"] = prefer

    try:
        response = await http.request(
            method,
            REST_URL,
            params=params,
            json=json,
            headers=headers
        )

    except httpx.HTTPError as error:
        print("SUPABASE CONNECTION ERROR:", repr(error))

        raise HTTPException(
            502,
            "Database is unreachable. Try again."
        )

    if response.status_code >= 300:
        # Show the actual Supabase error in the terminal
        print("\n========== SUPABASE ERROR ==========")
        print("METHOD:", method)
        print("STATUS:", response.status_code)
        print("RESPONSE:", response.text)
        print("====================================\n")

        raise HTTPException(
            502,
            "Database error. Check the backend terminal."
        )

    if response.content:
        try:
            return response.json()
        except ValueError:
            print("SUPABASE INVALID JSON:", response.text)
            raise HTTPException(502, "Invalid database response.")

    return None




@app.get("/api/posts")
async def list_posts():

    return await supa(
        "GET",
        params={
            "select": PUBLIC_FIELDS,
            "hidden": "eq.false",
            "order": "created_at.desc",
            "limit": "60",
        }
    )




@app.post("/api/posts", status_code=201)
async def create_post(body: NewPost, request: Request):

    rate_limit(
        f"post:{client_ip(request)}",
        POST_LIMIT,
        POST_WINDOW,
        "Too many posts. Try again in a few minutes."
    )

    match = TRACK_URL_RE.search(body.track_url)

    if not match:
        raise HTTPException(
            400,
            "That doesn't look like a Spotify track link."
        )

    message = body.message.strip()

    if not message:
        raise HTTPException(400, "Write a message first.")

    name = (body.name or "").strip()[:40] or None

    code = secrets.token_urlsafe(24)

    rows = await supa(
        "POST",
        json={
            "track_id": match.group(1),
            "message": message,
            "display_name": None if body.anonymous else name,
            "is_anonymous": body.anonymous,
            "delete_token_hash": sha256_hex(code),
        },
        prefer="return=representation"
    )

    if not rows:
        raise HTTPException(502, "Post could not be created.")

    post = {
        key: rows[0][key]
        for key in PUBLIC_FIELDS.split(",")
    }

    return {
        "post": post,
        "delete_code": code
    }




@app.delete("/api/posts/{post_id}", status_code=204)
async def delete_post(
    post_id: str,
    x_delete_code: str = Header(default="")
):

    if not UUID_RE.match(post_id):
        raise HTTPException(404, "Post not found.")

    rows = await supa(
        "GET",
        params={
            "select": "id,delete_token_hash",
            "id": f"eq.{post_id}"
        }
    )

    if not rows:
        raise HTTPException(404, "Post not found.")

    if not x_delete_code or not hmac.compare_digest(
        rows[0]["delete_token_hash"],
        sha256_hex(x_delete_code)
    ):
        raise HTTPException(
            403,
            "That delete code doesn't match this post."
        )

    await supa(
        "DELETE",
        params={"id": f"eq.{post_id}"}
    )

    return None




@app.post("/api/posts/{post_id}/report", status_code=204)
async def report_post(post_id: str, request: Request):

    if not UUID_RE.match(post_id):
        raise HTTPException(404, "Post not found.")

    rate_limit(
        f"report:{client_ip(request)}",
        REPORT_LIMIT,
        REPORT_WINDOW,
        "Too many reports. Try again later."
    )

    rows = await supa(
        "GET",
        params={
            "select": "id,report_count",
            "id": f"eq.{post_id}"
        }
    )

    if not rows:
        raise HTTPException(404, "Post not found.")

    count = rows[0]["report_count"] + 1

    await supa(
        "PATCH",
        params={"id": f"eq.{post_id}"},
        json={
            "report_count": count,
            "hidden": count >= HIDE_AT_REPORTS,
        }
    )

    return None




@app.post("/api/posts/{post_id}/like")
async def like_post(
    post_id: str,
    request: Request,
    undo: bool = False
):

    if not UUID_RE.match(post_id):
        raise HTTPException(404, "Post not found.")

    rate_limit(
        f"like:{client_ip(request)}",
        LIKE_LIMIT,
        LIKE_WINDOW,
        "Slow down a little and try again."
    )

    rows = await supa(
        "GET",
        params={
            "select": "id,likes",
            "id": f"eq.{post_id}"
        }
    )

    if not rows:
        raise HTTPException(404, "Post not found.")

    current_likes = rows[0]["likes"] or 0

    likes = max(
        0,
        current_likes + (-1 if undo else 1)
    )

    await supa(
        "PATCH",
        params={"id": f"eq.{post_id}"},
        json={"likes": likes},
        prefer="return=representation"
    )

    return {"likes": likes}




if not FRONTEND.exists():
    raise RuntimeError(
        f"Frontend folder not found: {FRONTEND}"
    )

app.mount(
    "/",
    StaticFiles(directory=FRONTEND, html=True),
    name="frontend"
)
