#!/usr/bin/env python3
"""Shared authentic Elden Ring media sourcing, WebP conversion, and shard validation utilities.

Strict policy: Authentic in-game screenshots, official FromSoftware/Bandai Namco
promotional or concept art, and authentic in-game item icons only. ZERO AI-generated artwork.
All temp/cache paths stay strictly on drive R:.
"""

from __future__ import annotations

import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"
MEDIA_DIR = DATA_DIR / "media"
CACHE_DIR = Path(r"R:\Temp\eldenring_media_cache")

USER_AGENT = "ErdtreeCodexArchiver/1.0 (+local-static-codex; authentic-game-media)"
FANDOM_API = "https://eldenring.fandom.com/api.php"

JUNK_FILE_RE = re.compile(
    r"(?:wiki[-_]?wordmark|site[-_]?logo|favicon|placeholder|no[-_]?image|stub|"
    r"spoiler|edit[-_]?icon|arrow|button|badge[-_]?icon|trophy|achievement|ps4|ps5|xbox|"
    r"controller|flag[-_]|language|discord|youtube|twitter|reddit|fandom|wikia|"
    r"commons|cc[-_]?by|map[-_]?marker|navbox|disambig|stat[-_]?icon|navsprite|"
    r"icon[-_]?runes|damage[-_]?negation|resistance[-_]?icon|fp[-_]?icon|hp[-_]?icon)",
    re.I,
)

PROFILES = {
    "places": {"max_w": 1280, "max_h": 760, "quality": 82, "min_w": 420, "min_h": 220, "alpha": False},
    "characters": {"max_w": 820, "max_h": 820, "quality": 84, "min_w": 180, "min_h": 150, "alpha": False},
    "items": {"max_w": 220, "max_h": 220, "quality": 88, "min_w": 48, "min_h": 48, "alpha": True},
}


def http_get_bytes(url: str, referer: Optional[str] = None, timeout: int = 20, retries: int = 3) -> bytes:
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "image/webp,image/png,image/jpeg,application/json,text/html,*/*;q=0.8",
    }
    if referer:
        headers["Referer"] = referer
    last_err: Optional[Exception] = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code in (429, 500, 502, 503, 504):
                time.sleep(1.5 * (attempt + 1))
                continue
            raise
        except Exception as e:
            last_err = e
            time.sleep(1.0 * (attempt + 1))
    raise RuntimeError(f"Failed GET {url}: {last_err}")


def fandom_api(params: Dict[str, Any], delay: float = 0.15) -> Dict[str, Any]:
    q = dict(params)
    q["format"] = "json"
    url = FANDOM_API + "?" + urllib.parse.urlencode(q)
    raw = http_get_bytes(url)
    if delay > 0:
        time.sleep(delay)
    return json.loads(raw.decode("utf-8"))


def strip_wikia_scale(url: str) -> str:
    if not url:
        return ""
    m = re.match(r"^(https?://static\.wikia\.nocookie\.net/[^?]+?/revision/latest)(?:/scale-to-width-down/\d+)?(\?.*)?$", url)
    if m:
        return m.group(1) + (m.group(2) or "")
    return url


def is_junk_filename(name: str) -> bool:
    low = name.lower()
    if low.endswith((".svg", ".gif", ".ogg", ".mp3", ".mp4", ".webm")):
        return True
    return bool(JUNK_FILE_RE.search(low))


def fandom_search(query: str, limit: int = 8) -> List[str]:
    res = fandom_api({"action": "query", "list": "search", "srsearch": query, "srlimit": str(limit)})
    return [item["title"] for item in res.get("query", {}).get("search", [])]


def fandom_page_summary(titles: List[str], thumb_size: int = 900) -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    for i in range(0, len(titles), 35):
        chunk = titles[i : i + 35]
        res = fandom_api(
            {
                "action": "query",
                "titles": "|".join(chunk),
                "redirects": "1",
                "prop": "pageimages|images|info",
                "inprop": "url",
                "pithumbsize": str(thumb_size),
                "imlimit": "40",
            }
        )
        pages = res.get("query", {}).get("pages", {})
        for page in pages.values():
            if "missing" in page:
                continue
            title = page.get("title", "")
            thumb = strip_wikia_scale(page.get("thumbnail", {}).get("source", ""))
            imgs = [im["title"] for im in page.get("images", []) if not is_junk_filename(im.get("title", ""))]
            out[title] = {
                "title": title,
                "url": page.get("fullurl") or f"https://eldenring.fandom.com/wiki/{urllib.parse.quote(title.replace(' ', '_'))}",
                "lead_image": thumb,
                "image_titles": imgs,
            }
    return out


def fandom_imageinfo(file_titles: List[str]) -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    for i in range(0, len(file_titles), 40):
        chunk = file_titles[i : i + 40]
        res = fandom_api(
            {
                "action": "query",
                "titles": "|".join(chunk),
                "prop": "imageinfo",
                "iiprop": "url|size|mime",
            }
        )
        for page in res.get("query", {}).get("pages", {}).values():
            infos = page.get("imageinfo") or []
            if not infos:
                continue
            info = infos[0]
            mime = info.get("mime", "")
            if not mime.startswith("image/") or mime in ("image/svg+xml", "image/gif"):
                continue
            out[page.get("title", "")] = {
                "title": page.get("title", ""),
                "url": strip_wikia_scale(info.get("url", "")),
                "descriptionurl": info.get("descriptionurl", ""),
                "width": int(info.get("width") or 0),
                "height": int(info.get("height") or 0),
                "mime": mime,
            }
    return out


def download_to_webp(
    url: str,
    dest_path: Path,
    profile_name: str,
    referer: Optional[str] = None,
    min_w: Optional[int] = None,
    min_h: Optional[int] = None,
) -> Tuple[int, int, int]:
    prof = PROFILES[profile_name]
    req_min_w = min_w if min_w is not None else prof["min_w"]
    req_min_h = min_h if min_h is not None else prof["min_h"]

    raw = http_get_bytes(url, referer=referer)
    if len(raw) < 400:
        raise ValueError(f"Downloaded payload too small ({len(raw)} bytes) from {url}")
    if raw[:15].lstrip().startswith((b"<!DOCTYPE", b"<html", b"<HTML", b"<svg", b"<?xml")):
        raise ValueError(f"Non-raster HTML/XML payload returned from {url}")

    with Image.open(io.BytesIO(raw)) as im:
        im.load()
        orig_w, orig_h = im.size
        if orig_w < req_min_w or orig_h < req_min_h:
            raise ValueError(f"Image too small ({orig_w}x{orig_h} < {req_min_w}x{req_min_h}) from {url}")

        if prof["alpha"]:
            if im.mode not in ("RGBA", "RGB"):
                im = im.convert("RGBA")
        else:
            if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                bg = Image.new("RGB", im.size, (11, 12, 16))
                rgba = im.convert("RGBA")
                bg.paste(rgba, mask=rgba.split()[3])
                im = bg
            elif im.mode != "RGB":
                im = im.convert("RGB")

        im.thumbnail((prof["max_w"], prof["max_h"]), Image.Resampling.LANCZOS)
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = dest_path.with_suffix(".tmp.webp")
        im.save(tmp_path, format="WEBP", quality=prof["quality"], method=6)
        os.replace(tmp_path, dest_path)
        w, h = im.size
    return w, h, dest_path.stat().st_size


def load_shard(path: Path, title: str = "", policy: str = "") -> Dict[str, Any]:
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return {
        "meta": {
            "title": title or f"The Codex of the Erdtree & Shadow — {path.stem}",
            "policy": policy or "Authentic in-game screenshots, official promotional/concept art, and game icons only. Zero AI-generated artwork.",
        },
        "entries": {},
    }


def save_shard(path: Path, data: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.json")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def validate_shard(shard_path: Path, section: str) -> Tuple[int, List[str]]:
    if section == "places":
        world = json.loads((DATA_DIR / "lore" / "cosmology_factions.json").read_text(encoding="utf-8"))
        valid_ids = {r["id"] for r in world["regions"]}
    elif section == "characters":
        valid_ids = set()
        for fn in ("characters_royals_dlc.json", "characters_tarnished_world.json"):
            d = json.loads((DATA_DIR / "lore" / fn).read_text(encoding="utf-8"))
            valid_ids.update(c["id"] for c in d["characters"])
    elif section == "items":
        d = json.loads((DATA_DIR / "items" / "items_master.json").read_text(encoding="utf-8"))
        valid_ids = {i["id"] for i in d["items"]} | {l["id"] for l in d.get("loading_screens", [])}
    else:
        raise ValueError(f"Unknown section: {section}")

    data = json.loads(shard_path.read_text(encoding="utf-8"))
    entries = data.get("entries", {})
    errors: List[str] = []
    img_count = 0
    for eid, rec in entries.items():
        if eid not in valid_ids:
            errors.append(f"Unknown {section} id: {eid}")
            continue
        imgs = rec.get("images", []) if isinstance(rec, dict) else rec
        for idx, img in enumerate(imgs):
            rel = str(img.get("file", "")).replace("\\", "/")
            p = REPO_ROOT / rel
            if not rel or not p.exists():
                errors.append(f"{eid}[{idx}]: missing file {rel}")
                continue
            try:
                with Image.open(p) as im:
                    im.verify()
            except Exception as exc:
                errors.append(f"{eid}[{idx}]: corrupt image {rel}: {exc}")
                continue
            if not img.get("alt"):
                errors.append(f"{eid}[{idx}]: missing alt")
            if not img.get("source_url"):
                errors.append(f"{eid}[{idx}]: missing source_url")
            img_count += 1
    return img_count, errors


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "validate":
        count, errs = validate_shard(Path(sys.argv[2]), sys.argv[3])
        if errs:
            print(f"[FAIL] {sys.argv[2]}: {len(errs)} errors:")
            for e in errs[:30]:
                print("  -", e)
            sys.exit(1)
        print(f"[OK] {sys.argv[2]}: {count} verified images, 0 errors.")
