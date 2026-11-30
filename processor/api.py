"""Talking to the web app. Only session data comes in and only results go out, never video."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ENV = Path(__file__).parent / ".env"
BATCH = 50


class ApiError(Exception):
    pass


class _NoRedirect(HTTPRedirectHandler):
    """A redirect would carry the token somewhere else."""

    def redirect_request(self, *args, **kwargs):
        return None


def settings(env: Path = ENV) -> tuple[str, str]:
    values = {}
    if env.is_file():
        for line in env.read_text(encoding="utf-8").splitlines():
            m = re.match(r"\s*(\w+)\s*=\s*(.*?)\s*$", line)
            if m:
                values[m[1]] = m[2].strip("\"'")
    url = os.environ.get("APP_URL") or values.get("APP_URL", "")
    token = os.environ.get("PROCESSOR_TOKEN") or values.get("PROCESSOR_TOKEN", "")
    if not url or not token:
        raise ApiError(f"Set APP_URL and PROCESSOR_TOKEN in {env} (copy .env.example).")
    parts = urlsplit(url)
    if parts.scheme != "https" and parts.hostname not in ("localhost", "127.0.0.1"):
        raise ApiError("APP_URL must start with https, or the token would travel in the open.")
    return url.rstrip("/"), token


def _call(path: str, body: dict | None = None) -> dict:
    url, token = settings()
    request = Request(
        url + path,
        data=None if body is None else json.dumps(body).encode(),
        headers={"authorization": f"Bearer {token}", "content-type": "application/json"},
    )
    try:
        with build_opener(_NoRedirect).open(request, timeout=60) as res:
            return json.load(res)
    except HTTPError as e:
        try:
            why = json.load(e).get("error", "")
        except (ValueError, AttributeError):
            why = ""
        if e.code == 401:
            why = "The app refused PROCESSOR_TOKEN. Is it the same in the app's settings?"
        raise ApiError(f"{path.split('?')[0]} failed ({e.code}). {why}".strip()) from None
    except (URLError, TimeoutError) as e:
        raise ApiError(f"Could not reach {url}: {getattr(e, 'reason', e)}") from None


def fetch_session(session: str) -> dict:
    return _call(f"/api/processor?session={quote(session, safe='')}")


def upload(solves: list[dict]) -> int:
    sent = 0
    for i in range(0, len(solves), BATCH):
        sent += len(_call("/api/solves", {"solves": solves[i : i + BATCH]})["saved"])
    return sent
