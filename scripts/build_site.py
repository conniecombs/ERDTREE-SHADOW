#!/usr/bin/env python3
"""
build_site.py — Static Offline Bundle Compiler & Cross-Reference Engine
for "The Codex of the Erdtree & Land of Shadow: Complete History of Elden Ring".

Reads canonical JSON from data/ (or --data-dir)
and compiles offline JavaScript bundles into assets/data/
(or --out-dir) for dual compatibility across file:/// and http://localhost.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import time
from pathlib import Path
from typing import Any

if __package__:
    from .evidence import validate
else:
    from evidence import validate

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = REPO_ROOT / "data"
DEFAULT_OUT_DIR = REPO_ROOT / "assets" / "data"

# Generic words that must never be used alone as a single-word moniker regex
GENERIC_PROPER_STOPWORDS = {
    "Queen", "King", "Lord", "Lords", "Lady", "Knight", "Knights", "Sir",
    "Saint", "Father", "Mother", "Brother", "Sister", "Prince", "Princess",
    "Witch", "Hunter", "Soldier", "Soldiers", "Spirit", "Spirits", "Ancient",
    "Dragon", "Dragons", "Great", "Bear", "Red", "Black", "White", "Blue",
    "Gold", "Golden", "Shadow", "Fire", "Flame", "Blood", "Bloody", "Death",
    "Night", "Moon", "Full", "Dark", "Star", "Stars", "Finger", "Fingers",
    "Two", "Three", "Hand", "Blade", "Sword", "Master", "Elder", "Chief",
    "Old", "Mad", "Blind", "Pureblood", "Needle", "Redmane", "Carian",
    "Royal", "First", "Second", "Third", "Twin", "Maiden", "Maidens",
    "Husk", "Husks", "Reader", "Crone", "Crones", "Merchant", "Nomadic",
    "Living", "Jar", "Jars", "Warrior", "Champion", "Hero", "God", "Gods",
    "Goddess", "Beast", "Serpent", "Base", "Avatar", "Giant", "Monk",
    "Priestess", "Count", "Commander", "General", "Praetor", "Lunar",
    "Starscourge", "Promised", "Consort", "Omen", "Fell", "Grafted",
    "Naturalborn", "Void", "Regal", "Ancestor", "Mimic", "Tear", "Dancer",
    "Divine", "Dancing", "Lion", "Putrescent", "Dread", "Bud", "Inquisitor",
    "Curseblade", "Demi", "Human", "Swordmaster", "Festering", "Fingerprint",
    "Tongue", "Raging", "Wolf", "Errant", "Sorcerer", "Sorceress", "Preceptor",
    "War", "Counselor", "Half", "Pastor", "Vows", "Seamster", "Revenger",
    "Mask", "Untethered", "Blackguard", "Big", "Idle", "Horned", "Iron",
    "Fist", "Sage", "Violet", "Gatekeeper", "Bell", "Bearing", "Castellan",
    "Lionhearted", "Tarnished", "Eater", "Recusant", "Claw", "Cleanrot",
    "Ringleader", "Banished", "Headless", "Bloodhound", "Crucible",
    "Omenkiller", "Perfumer", "Depraved", "Sleeping", "Arrow", "Battlemage",
    "Stormhawk", "Alabaster", "Onyx", "Envoys", "Envoy", "Ghost", "Ghosts",
    "Furnace", "Golem", "Golems", "Potentate", "Potentates", "Ghostflame",
    "Lamenter", "Bloodfiend", "Swordhand", "Dryleaf", "Forager", "Brood",
    "Hornsent", "Grandam", "Moore", "Servant", "Servants", "Companion",
    "Priest", "Priests", "Proprietress", "Scout", "Assassin", "Assassins",
    "Tarnished", "Noble", "Nobles", "Scholar", "Scholars", "Redeemer",
    "Vengeance", "Vortex", "Steed", "Spectral", "Ruin", "Ruins", "Shaded",
    "Castle", "Tower", "Manor", "Church", "Academy", "Cuckoo", "Haligtree",
    "Erdtree", "Scadutree", "Order", "House", "Land", "Reeds", "Eochaid",
    "Loux", "Hoslow", "Marais", "Snow",
    "Elden", "Glintstone", "Roundtable", "Table", "Hold", "Lands", "Between",
    "Realm", "Volcano", "Raya", "Lucaria", "Leyndell", "Nokron", "Nokstella",
    "Sellia", "Farum", "Azula", "Belurat", "Rauh", "Disciple", "Beloved",
    "Child", "Village", "Grandmother", "Usher", "Lampwood", "Devotee",
    "Grace", "Lost", "Conspectus", "Founders", "Undersized", "Towering",
    "Little", "Sisters", "Four", "Blighted", "Bloom", "Tibia", "Mariners",
    "Zamor", "Baleful", "Nameless", "Masks", "Viscount", "Confessor",
    "Prelate", "Valiant", "Gargoyle", "Gargoyles", "Kindred", "Draconic",
    "Tree", "Sentinel", "Sentinels", "Cavalry", "Twins", "Flying", "Magma",
    "Wyrm", "Jagged", "Peak", "Drake", "Drakes", "Gravebird", "Gravebirds",
    "Charo", "Spiritgrave", "Keepers", "Bird", "Birds", "Warriors", "Queens",
    "Silver", "Head", "Wet", "Nurse",
}

# Explicit extra monikers for multi-aspect or tricky characters
CURATED_CHAR_ALIASES: dict[str, list[str]] = {
    "marika": ["Queen Marika", "Marika's", "Marika"],
    "radagon": ["Radagon"],
    "godfrey": ["Godfrey", "Hoarah Loux", "Serosh"],
    "hoarah_loux": ["Hoarah Loux", "Godfrey"],
    "rennala": ["Rennala"],
    "ranni": ["Ranni", "Renna"],
    "radahn": ["Radahn"],
    "rykard": ["Rykard", "Eiglay"],
    "malenia": ["Malenia"],
    "miquella": ["Miquella"],
    "st_trina": ["St. Trina", "Trina"],
    "messmer": ["Messmer"],
    "melina": ["Melina"],
    "godwyn": ["Godwyn", "Prince of Death"],
    "morgott": ["Morgott", "Margit"],
    "mohg": ["Mohg"],
    "godrick": ["Godrick"],
    "maliketh": ["Maliketh", "Gurranq"],
    "placidusax": ["Placidusax"],
    "fortissax": ["Fortissax"],
    "lansseax": ["Lansseax"],
    "gransax": ["Gransax"],
    "bayle": ["Bayle"],
    "metyr": ["Metyr"],
    "midra": ["Midra", "Nanaya"],
    "rellana": ["Rellana"],
    "romina": ["Romina"],
    "gaius": ["Gaius"],
    "ansbach": ["Ansbach"],
    "leda": ["Leda"],
    "thiollier": ["Thiollier"],
    "freyja": ["Freyja"],
    "moore": ["Moore"],
    "igon": ["Igon"],
    "florissax": ["Florissax"],
    "ymir": ["Count Ymir", "Ymir"],
    "jolan": ["Jolán", "Jolan"],
    "queelign": ["Queelign"],
    "dane": ["Dryleaf Dane"],
    "alexander": ["Alexander"],
    "jar_bairn": ["Jar-Bairn"],
    "millicent": ["Millicent"],
    "gowry": ["Gowry"],
    "gideon": ["Gideon", "Ofnir"],
    "nepheli": ["Nepheli"],
    "corhyn": ["Corhyn"],
    "goldmask": ["Goldmask"],
    "fia": ["Fia", "Deathbed Companion"],
    "dung_eater": ["Dung Eater"],
    "rogier": ["Rogier"],
    "hewg": ["Hewg"],
    "roderika": ["Roderika"],
    "enia": ["Enia"],
    "vyke": ["Vyke"],
    "blaidd": ["Blaidd"],
    "iji": ["Iji"],
    "seluvis": ["Seluvis"],
    "pidia": ["Pidia"],
    "sellen": ["Sellen"],
    "jerren": ["Jerren"],
    "thops": ["Thops"],
    "azur": ["Primeval Sorcerer Azur", "Azur"],
    "lusat": ["Lusat"],
    "miriel": ["Miriel"],
    "latenna": ["Latenna"],
    "albus": ["Old Albus", "Albus"],
    "boc": ["Boc"],
    "hyetta": ["Hyetta"],
    "shabriri": ["Shabriri"],
    "varre": ["Varré", "Varre"],
    "tanith": ["Tanith"],
    "rya": ["Rya", "Zorayas"],
    "bernahl": ["Bernahl"],
    "diallos": ["Diallos"],
    "patches": ["Patches"],
    "boggart": ["Boggart"],
    "yura": ["Yura"],
    "eleonora": ["Eleonora"],
    "kenneth_haight": ["Kenneth Haight"],
    "gostoc": ["Gostoc"],
    "kale": ["Kalé", "Kale"],
    "elemer": ["Elemer"],
    "finlay": ["Finlay"],
    "tiche": ["Tiche", "Alecto"],
    "kristoff": ["Kristoff"],
    "lhutel": ["Lhutel"],
    "oleg": ["Oleg"],
    "engvall": ["Engvall"],
    "ordovis": ["Ordovis"],
    "siluria": ["Siluria"],
}


def slugify(text: str) -> str:
    if not text:
        return ""
    s = text.lower().replace("’", "'").replace("é", "e").replace("á", "a").replace("ó", "o")
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_")


def normalize_dlc(val: Any) -> str:
    if not val:
        return "Base Game"
    s = str(val).strip()
    sl = s.lower()
    if "both" in sl or ("base" in sl and ("shadow" in sl or "dlc" in sl)):
        return "Both"
    if "shadow" in sl or "sote" in sl or "dlc" in sl or "erdtree" in sl and "shadow" in sl:
        return "Shadow of the Erdtree"
    return "Base Game"


def stringify_clean(val: Any) -> str:
    """Safely convert strings, lists, or dicts into clean prose without [object Object]."""
    if val is None:
        return ""
    if isinstance(val, str):
        return val.strip()
    if isinstance(val, (int, float, bool)):
        return str(val)
    if isinstance(val, list):
        parts = []
        for item in val:
            if isinstance(item, str):
                if item.strip():
                    parts.append(item.strip())
            elif isinstance(item, dict):
                h = item.get("heading") or item.get("title") or item.get("stage") or item.get("step") or item.get("location") or ""
                b = item.get("body") or item.get("content") or item.get("detail") or item.get("description") or item.get("text") or ""
                if h and b:
                    parts.append(f"{h}: {stringify_clean(b)}")
                elif h or b:
                    parts.append(stringify_clean(h or b))
                else:
                    parts.append(", ".join(f"{k}: {stringify_clean(v)}" for k, v in item.items() if v))
            else:
                parts.append(str(item))
        return "\n\n".join(parts)
    if isinstance(val, dict):
        lines = []
        for k, v in val.items():
            if v:
                label = str(k).replace("_", " ").title()
                lines.append(f"{label}: {stringify_clean(v)}")
        return "\n\n".join(lines)
    return str(val)


def extract_sections(val: Any) -> list[dict[str, str]]:
    """Extract structured [{heading, body}] sections if val is structured."""
    if isinstance(val, list):
        sections = []
        for idx, item in enumerate(val):
            if isinstance(item, dict):
                h = stringify_clean(item.get("heading") or item.get("title") or item.get("name") or item.get("stage") or f"Part {idx + 1}")
                b = stringify_clean(item.get("body") or item.get("content") or item.get("text") or item.get("detail") or item.get("description") or "")
                if b or h:
                    sections.append({"heading": h, "body": b})
        return sections
    if isinstance(val, dict):
        sections = []
        for k, v in val.items():
            if v:
                sections.append({
                    "heading": str(k).replace("_", " ").title(),
                    "body": stringify_clean(v),
                })
        return sections
    return []


def ensure_str_list(val: Any) -> list[str]:
    if not val:
        return []
    if isinstance(val, str):
        # Could be comma-separated or single entry
        return [val.strip()] if val.strip() else []
    if isinstance(val, list):
        out = []
        for x in val:
            if isinstance(x, str) and x.strip():
                out.append(x.strip())
            elif isinstance(x, dict):
                name = x.get("name") or x.get("title") or x.get("item") or x.get("step")
                detail = x.get("role") or x.get("detail") or x.get("description")
                if name and detail:
                    out.append(f"{name} ({detail})")
                elif name or detail:
                    out.append(stringify_clean(name or detail))
        return out
    return [stringify_clean(val)]


def normalize_citations(raw: Any) -> list[dict[str, Any]]:
    if not raw or not isinstance(raw, list):
        return []
    out = []
    for c in raw:
        if isinstance(c, dict):
            ctype = str(c.get("type") or "item").lower().strip()
            if "dialog" in ctype or "quote" in ctype or "talk" in ctype or "speak" in ctype:
                ctype = "dialogue"
            elif "item" in ctype or "weapon" in ctype or "spell" in ctype or "talisman" in ctype or "armor" in ctype:
                ctype = "item"
            else:
                ctype = "lore"
            source = stringify_clean(c.get("source") or c.get("item") or c.get("speaker") or c.get("name") or c.get("title") or "Primary Source")
            quote = stringify_clean(c.get("quote") or c.get("text") or c.get("line") or c.get("excerpt") or c.get("caption") or "")
            refs = {k: c[k] for k in ("item_id", "speaker_id", "line_ids") if k in c}
            out.append({"type": ctype, "source": source, "quote": quote, **refs})
        elif isinstance(c, str) and c.strip():
            if ":" in c:
                src, qt = c.split(":", 1)
                out.append({"type": "item", "source": src.strip(), "quote": qt.strip().strip('"')})
            else:
                out.append({"type": "item", "source": c.strip(), "quote": ""})
    return out


def load_json_optional(path: Path, warnings: list[str]) -> Any:
    if not path.exists():
        warnings.append(f"Missing dataset file: {path}")
        return None
    text = path.read_text(encoding="utf-8-sig")
    return json.loads(text)


def compile_story(raw: Any) -> dict[str, Any]:
    if not raw or not isinstance(raw, dict):
        return {
            "overview": {
                "title": "The Codex of the Erdtree & Land of Shadow",
                "epigraph": "",
                "introduction": "",
                "dlc_scope_note": "",
            },
            "mysteries_resolved": [],
            "eras": [],
        }

    ov_raw = raw.get("overview") if isinstance(raw.get("overview"), dict) else {}
    overview = {
        "title": stringify_clean(ov_raw.get("title") or raw.get("title") or "The Codex of the Erdtree & Land of Shadow"),
        "epigraph": stringify_clean(ov_raw.get("epigraph") or raw.get("epigraph") or ""),
        "introduction": stringify_clean(ov_raw.get("introduction") or ov_raw.get("intro") or ov_raw.get("summary") or ""),
        "dlc_scope_note": stringify_clean(ov_raw.get("dlc_scope_note") or ov_raw.get("scope_note") or ov_raw.get("continuity_note") or ""),
    }

    # Normalize mysteries_resolved (list or dict)
    myst_raw = raw.get("mysteries_resolved") or raw.get("mysteries") or []
    mysteries = []
    if isinstance(myst_raw, dict):
        myst_iter = [{"id": k, **(v if isinstance(v, dict) else {"content": v})} for k, v in myst_raw.items()]
    elif isinstance(myst_raw, list):
        myst_iter = myst_raw
    else:
        myst_iter = []

    for idx, m in enumerate(myst_iter):
        if not isinstance(m, dict):
            continue
        title = stringify_clean(m.get("title") or m.get("mystery") or m.get("heading") or m.get("name") or f"Mystery {idx + 1}")
        mid = slugify(str(m.get("id") or title or f"mystery_{idx + 1}"))
        body_raw = m.get("content") or m.get("resolution") or m.get("analysis") or m.get("body") or m.get("essay") or m.get("answer") or ""
        sections = extract_sections(m.get("sections") or body_raw)
        content = stringify_clean(body_raw)
        summary = stringify_clean(m.get("summary") or m.get("question") or m.get("core_question") or m.get("subtitle") or m.get("verdict") or "")
        if not summary and content:
            first_para = content.split("\n\n")[0]
            summary = first_para[:240] + ("…" if len(first_para) > 240 else "")
        dlc_guess = m.get("dlc")
        if not dlc_guess:
            low = (title + " " + content[:600]).lower()
            if any(w in low for w in ("metyr", "shaman", "hornsent", "messmer", "scadu", "enir-ilim", "st. trina", "bayle", "divinity")):
                dlc_guess = "Shadow of the Erdtree"
            else:
                dlc_guess = "Base Game"
        mysteries.append({
            "id": mid,
            "title": title,
            "summary": summary,
            "content": content,
            "sections": sections,
            "verdict": m.get("evidence"),
            "evidence": m.get("evidence"),
            "answer_short": m.get("answer_short"),
            "reading": m.get("reading"),
            "source_note": m.get("source_note"),
            "key_figures": ensure_str_list(m.get("key_figures") or m.get("related_characters") or m.get("figures")),
            "citations": normalize_citations(m.get("citations") or m.get("evidence") or m.get("sources")),
            "dlc": normalize_dlc(dlc_guess),
        })

    # Normalize eras
    eras_raw = raw.get("eras") or []
    eras = []
    for idx, e in enumerate(eras_raw):
        if not isinstance(e, dict):
            continue
        order = int(e.get("order") or (idx + 1))
        eid = str(e.get("id") or f"era_{order}")
        era_label = stringify_clean(e.get("era_label") or f"Era {order}")
        title = stringify_clean(e.get("title") or era_label)
        # Strip duplicate prefix if title starts with "Era I: " and era_label is "Era I"
        if title.lower().startswith(era_label.lower() + ":"):
            title = title[len(era_label) + 1 :].strip()

        ke_raw = e.get("key_events") or []
        key_events = []
        for ke in ke_raw:
            if isinstance(ke, dict):
                ev = stringify_clean(ke.get("event") or ke.get("title") or ke.get("name") or "")
                dtl = stringify_clean(ke.get("detail") or ke.get("description") or ke.get("summary") or "")
                if ev or dtl:
                    key_events.append({"event": ev or "Key Event", "detail": dtl})
            elif isinstance(ke, str) and ke.strip():
                if ":" in ke:
                    ev, dtl = ke.split(":", 1)
                    key_events.append({"event": ev.strip(), "detail": dtl.strip()})
                else:
                    key_events.append({"event": ke.strip(), "detail": ""})

        ch_raw = e.get("chapters") or []
        chapters = []
        for cidx, ch in enumerate(ch_raw):
            if not isinstance(ch, dict):
                continue
            chid = str(ch.get("id") or f"{eid}_ch_{cidx + 1}")
            ch_title = stringify_clean(ch.get("title") or ch.get("heading") or f"Chapter {cidx + 1}")
            c_body_raw = ch.get("content") or ch.get("body") or ch.get("text") or ch.get("sections") or ""
            c_sections = extract_sections(ch.get("sections") or (c_body_raw if isinstance(c_body_raw, list) else None))
            c_content = stringify_clean(c_body_raw)
            chapters.append({
                "id": chid,
                "dlc": normalize_dlc(ch.get("dlc") or e.get("dlc")),
                "title": ch_title,
                "subtitle": stringify_clean(ch.get("subtitle") or ch.get("summary") or ""),
                "content": c_content,
                "sections": c_sections,
                "key_figures": ensure_str_list(ch.get("key_figures") or ch.get("characters") or ch.get("figures")),
                "citations": normalize_citations(ch.get("citations") or ch.get("sources")),
            })

        eras.append({
            "id": eid,
            "order": order,
            "era_label": era_label,
            "dlc": normalize_dlc(e.get("dlc")),
            "title": title,
            "subtitle": stringify_clean(e.get("subtitle") or ""),
            "summary": stringify_clean(e.get("summary") or e.get("overview") or ""),
            "key_events": key_events,
            "chapters": chapters,
        })

    eras.sort(key=lambda x: x["order"])
    return {
        "overview": overview,
        "mysteries_resolved": mysteries,
        "eras": eras,
    }


def compile_characters(royals_raw: Any, tarnished_raw: Any) -> dict[str, Any]:
    merged: dict[str, dict[str, Any]] = {}
    groups = []

    sources = [
        ("royals_dlc", "Deities, Demigods & Shadow of the Erdtree", royals_raw),
        ("tarnished_world", "Tarnished, Quest NPCs & Legends", tarnished_raw),
    ]

    for group_key, default_group_title, src in sources:
        if not src:
            continue
        if isinstance(src, dict):
            gtitle = stringify_clean(src.get("group_title") or default_group_title)
            chars = src.get("characters") or []
        elif isinstance(src, list):
            gtitle = default_group_title
            chars = src
        else:
            continue
        groups.append({"id": group_key, "title": gtitle})

        for idx, c in enumerate(chars):
            if not isinstance(c, dict):
                continue
            name = stringify_clean(c.get("name") or f"Character {idx + 1}")
            cid = slugify(str(c.get("id") or name))
            if not cid:
                continue

            bio_raw = c.get("biography") or []
            biography = []
            if isinstance(bio_raw, list):
                for bidx, b in enumerate(bio_raw):
                    if isinstance(b, dict):
                        biography.append({
                            "heading": stringify_clean(b.get("heading") or b.get("title") or f"Section {bidx + 1}"),
                            "body": stringify_clean(b.get("body") or b.get("content") or b.get("text") or ""),
                        })
                    elif isinstance(b, str) and b.strip():
                        biography.append({"heading": f"Chronicle {bidx + 1}", "body": b.strip()})
            elif isinstance(bio_raw, str) and bio_raw.strip():
                biography.append({"heading": "Biography", "body": bio_raw.strip()})

            quotes_raw = c.get("iconic_quotes") or c.get("quotes") or []
            quotes = []
            if isinstance(quotes_raw, list):
                for q in quotes_raw:
                    if isinstance(q, dict):
                        qt = stringify_clean(q.get("quote") or q.get("line") or q.get("text") or "")
                        if qt:
                            quotes.append({
                                "speaker": stringify_clean(q.get("speaker") or name),
                                "quote": qt,
                                "context": stringify_clean(q.get("context") or q.get("location") or ""),
                            })
                    elif isinstance(q, str) and q.strip():
                        quotes.append({"speaker": name, "quote": q.strip(), "context": ""})

            quest_raw = c.get("quest_or_encounter") or c.get("questline") or c.get("encounter") or ""
            entry = {
                "id": cid,
                "name": name,
                "group_id": group_key,
                "group_title": gtitle,
                "aliases": ensure_str_list(c.get("aliases") or c.get("titles")),
                "category": stringify_clean(c.get("category") or default_group_title),
                "dlc": normalize_dlc(c.get("dlc")),
                "affiliations": ensure_str_list(c.get("affiliations") or c.get("faction")),
                "locations": ensure_str_list(c.get("locations") or c.get("location")),
                "lineage": stringify_clean(c.get("lineage") or ""),
                "summary": stringify_clean(c.get("summary") or c.get("overview") or ""),
                "biography": biography,
                "quest_or_encounter": stringify_clean(quest_raw),
                "quest_sections": extract_sections(quest_raw),
                "associated_items": ensure_str_list(c.get("associated_items") or c.get("items")),
                "iconic_quotes": quotes,
            }

            if cid in merged:
                existing = merged[cid]
                # Keep richer biography, merge aliases/items/quotes
                existing_words = sum(len(s["body"].split()) for s in existing["biography"])
                new_words = sum(len(s["body"].split()) for s in entry["biography"])
                if new_words > existing_words:
                    for field in ("name", "category", "summary", "biography", "quest_or_encounter", "quest_sections", "lineage"):
                        if entry[field]:
                            existing[field] = entry[field]
                for list_field in ("aliases", "affiliations", "locations", "associated_items"):
                    seen = {x.lower() for x in existing[list_field]}
                    for x in entry[list_field]:
                        if x.lower() not in seen:
                            existing[list_field].append(x)
                            seen.add(x.lower())
                if existing["dlc"] != entry["dlc"]:
                    existing["dlc"] = "Both"
            else:
                merged[cid] = entry

    characters = list(merged.values())
    categories: dict[str, int] = {}
    for ch in characters:
        categories[ch["category"]] = categories.get(ch["category"], 0) + 1

    return {
        "groups": groups,
        "categories": categories,
        "characters": characters,
    }


def compile_endings(raw: Any) -> dict[str, Any]:
    if not raw:
        return {"endings": []}
    arr = raw.get("endings") if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
    endings = []
    for idx, e in enumerate(arr or []):
        if not isinstance(e, dict):
            continue
        name = stringify_clean(e.get("name") or e.get("title") or f"Ending {idx + 1}")
        eid = slugify(str(e.get("id") or name))
        vt_raw = e.get("verbatim_transcript") or e.get("transcript") or e.get("dialogue") or []
        transcript = []
        if isinstance(vt_raw, list):
            for line_obj in vt_raw:
                if isinstance(line_obj, dict):
                    txt = stringify_clean(line_obj.get("line") or line_obj.get("text") or line_obj.get("quote") or "")
                    if txt:
                        transcript.append({
                            "speaker": stringify_clean(line_obj.get("speaker") or e.get("patron_or_architect") or "Narrator"),
                            "line": txt,
                            "context": stringify_clean(line_obj.get("context") or line_obj.get("note") or ""),
                            **{k: line_obj[k] for k in ("speaker_id", "line_ids") if k in line_obj},
                        })
                elif isinstance(line_obj, str) and line_obj.strip():
                    transcript.append({"speaker": "Narrator", "line": line_obj.strip(), "context": ""})
        elif isinstance(vt_raw, str) and vt_raw.strip():
            transcript.append({"speaker": "Transcript", "line": vt_raw.strip(), "context": ""})

        analysis_raw = e.get("translation_and_lore_analysis") or e.get("lore_analysis") or e.get("analysis") or ""
        endings.append({
            "id": eid,
            "name": name,
            "type": stringify_clean(e.get("type") or "Ending"),
            "kind": e.get("kind"),
            "dlc": normalize_dlc(e.get("dlc")),
            "patron_or_architect": stringify_clean(e.get("patron_or_architect") or e.get("patron") or ""),
            "mending_item": stringify_clean(e.get("mending_item") or e.get("key_item") or "None (Fractured Marika)"),
            "summary": stringify_clean(e.get("summary") or ""),
            "unlock_steps": ensure_str_list(e.get("unlock_steps") or e.get("steps")),
            "point_of_no_return": stringify_clean(e.get("point_of_no_return") or e.get("lockout_warning") or ""),
            "verbatim_transcript": transcript,
            "translation_and_lore_analysis": stringify_clean(analysis_raw),
            "analysis_sections": extract_sections(analysis_raw),
            "citations": normalize_citations(e.get("citations") or e.get("sources")),
        })
    return {"endings": endings}


def classify_edge_relation(rel: str) -> str:
    rl = rel.lower()
    if any(w in rl for w in ("same", "dual", "other self", "alter", "divest", "aspect", "half", "shared")):
        return "identity"
    if any(w in rl for w in ("consort", "spous", "marri", "wed", "husband", "wife", "betroth", "vow")):
        return "consort"
    if any(w in rl for w in ("parent", "mother", "father", "child", "son", "daughter", "offspring", "born", "twin", "lineage", "descend", "sibling", "brother", "sister")):
        return "bloodline"
    if any(w in rl for w in ("vessel", "emissary", "patron", "outer god", "curse", "blessing", "chosen", "empyrean")):
        return "cosmic"
    if any(w in rl for w in ("rival", "betray", "slew", "slain", "enemy", "war", "rebel", "usurp")):
        return "conflict"
    return "allegiance"


def compile_world(raw: Any, npcs_places_raw: Any, characters: list[dict[str, Any]]) -> dict[str, Any]:
    if not raw or not isinstance(raw, dict):
        raw = {}

    char_by_id = {c["id"]: c["id"] for c in characters}
    char_by_name: dict[str, str] = {}
    for c in characters:
        char_by_name[slugify(c["name"])] = c["id"]
        for al in c["aliases"]:
            char_by_name[slugify(al)] = c["id"]
        # Also index core short name before comma or title
        short = re.sub(r"^(queen|king|lord|lady|lunar princess|starscourge|praetor|sir|count|needle knight|pureblood knight|redmane|swordhand of night|fire knight|iron fist|sorceress|sorcerer|witch-hunter|brother|finger reader|blacksmith master|white mask|bloody finger hunter)\s+", "", c["name"], flags=re.I)
        short = short.split(",")[0].split(" the ")[0].strip()
        if len(short) >= 3 and slugify(short) not in char_by_name:
            char_by_name[slugify(short)] = c["id"]

    gods = []
    for idx, g in enumerate(raw.get("outer_gods_and_divine_forces") or raw.get("outer_gods") or []):
        if not isinstance(g, dict):
            continue
        name = stringify_clean(g.get("name") or f"Cosmic Force {idx + 1}")
        gid = slugify(str(g.get("id") or name))
        lore_raw = g.get("deep_lore") or g.get("lore") or g.get("description") or g.get("analysis") or ""
        dlc_val = g.get("dlc")
        if not dlc_val:
            low = (name + " " + stringify_clean(lore_raw)[:500]).lower()
            dlc_val = "Both" if ("shadow" in low or "metyr" in low or "abyssal" in low or "romina" in low or "midra" in low) else "Base Game"
        gods.append({
            "id": gid,
            "name": name,
            "domain": stringify_clean(g.get("domain") or g.get("sphere") or ""),
            "dlc": normalize_dlc(dlc_val),
            "champions_and_vassals": ensure_str_list(g.get("champions_and_vassals") or g.get("vassals") or g.get("champions")),
            "sacred_relics": ensure_str_list(g.get("sacred_relics") or g.get("relics") or g.get("items")),
            "deep_lore": stringify_clean(lore_raw),
            "sections": extract_sections(lore_raw),
            "citations": normalize_citations(g.get("citations") or g.get("sources")),
        })

    factions = []
    for idx, f in enumerate(raw.get("factions_and_orders") or raw.get("factions") or []):
        if not isinstance(f, dict):
            continue
        name = stringify_clean(f.get("name") or f"Faction {idx + 1}")
        fid = slugify(str(f.get("id") or name))
        hist_raw = f.get("history") or f.get("lore") or f.get("description") or ""
        dlc_val = f.get("dlc")
        if not dlc_val:
            low = (name + " " + stringify_clean(f.get("headquarters")) + " " + stringify_clean(hist_raw)[:400]).lower()
            dlc_val = "Shadow of the Erdtree" if any(k in low for k in ("hornsent", "messmer", "fire knight", "black knight", "miquella's follower", "enir-ilim", "belurat", "shadow keep", "forager", "finger ruin", "inquisitor")) else "Base Game"
        factions.append({
            "id": fid,
            "name": name,
            "era": stringify_clean(f.get("era") or ""),
            "dlc": normalize_dlc(dlc_val),
            "leaders": ensure_str_list(f.get("leaders") or f.get("leader")),
            "headquarters": stringify_clean(f.get("headquarters") or f.get("base") or ""),
            "ideology": stringify_clean(f.get("ideology") or f.get("creed") or ""),
            "history": stringify_clean(hist_raw),
            "sections": extract_sections(hist_raw),
            "citations": normalize_citations(f.get("citations") or f.get("sources")),
        })

    regions = []
    for idx, r in enumerate(raw.get("regions") or []):
        if not isinstance(r, dict):
            continue
        name = stringify_clean(r.get("name") or f"Region {idx + 1}")
        rid = slugify(str(r.get("id") or name))
        subs = []
        for sr in r.get("subregions") or []:
            if isinstance(sr, dict):
                subs.append({
                    "name": stringify_clean(sr.get("name") or sr.get("title") or "Subregion"),
                    "lore": stringify_clean(sr.get("lore") or sr.get("description") or sr.get("overview") or ""),
                })
            elif isinstance(sr, str) and sr.strip():
                subs.append({"name": sr.strip(), "lore": ""})
        regions.append({
            "id": rid,
            "name": name,
            "dlc": normalize_dlc(r.get("dlc")),
            "overview": stringify_clean(r.get("overview") or r.get("description") or r.get("lore") or ""),
            "subregions": subs,
            "key_bosses_and_npcs": ensure_str_list(r.get("key_bosses_and_npcs") or r.get("bosses") or r.get("notable_figures")),
            "citations": normalize_citations(r.get("citations") or r.get("sources")),
        })

    god_by_id = {g["id"]: g["id"] for g in gods}
    god_by_name_slug = {slugify(g["name"]): g["id"] for g in gods}
    lg_raw = raw.get("lineage_graph") if isinstance(raw.get("lineage_graph"), dict) else {}
    nodes = []
    node_ids_seen = set()
    for n in lg_raw.get("nodes") or []:
        if not isinstance(n, dict):
            continue
        nid = slugify(str(n.get("id") or n.get("name") or ""))
        if not nid or nid in node_ids_seen:
            continue
        node_ids_seen.add(nid)
        nname = stringify_clean(n.get("name") or nid)
        nslug = slugify(nname)
        short_slug = slugify(nname.split(",")[0].split("(")[0].strip())
        resolved_char = (
            char_by_id.get(nid)
            or char_by_name.get(nid)
            or char_by_name.get(nslug)
            or char_by_name.get(short_slug)
        )
        # Fallback prefix check for characters
        if not resolved_char:
            for c in characters:
                if c["id"] == nid or nid.startswith(c["id"] + "_") or c["id"].startswith(nid + "_"):
                    resolved_char = c["id"]
                    break
        resolved_god = god_by_id.get(nid) or god_by_id.get(nslug) or god_by_name_slug.get(nid) or god_by_name_slug.get(nslug)
        if not resolved_god:
            clean_key = re.sub(r"^the_", "", nid)
            for g in gods:
                gslug = slugify(g["name"])
                if clean_key and len(clean_key) >= 4 and (clean_key in g["id"] or clean_key in gslug):
                    resolved_god = g["id"]
                    break
        nodes.append({
            "id": nid,
            "name": nname,
            "group": stringify_clean(n.get("group") or "Royal Lineage"),
            "title": stringify_clean(n.get("title") or n.get("role") or ""),
            "char_id": resolved_char,
            "god_id": resolved_god,
        })

    edges = []
    for e in lg_raw.get("edges") or []:
        if not isinstance(e, dict):
            continue
        src_id = slugify(str(e.get("from") or e.get("source") or ""))
        dst_id = slugify(str(e.get("to") or e.get("target") or ""))
        rel = stringify_clean(e.get("relation") or e.get("label") or e.get("type") or "Connected")
        if src_id in node_ids_seen and dst_id in node_ids_seen:
            edges.append({
                "from": src_id,
                "to": dst_id,
                "relation": rel,
                "category": classify_edge_relation(rel),
                **({"evidence": e["evidence"]} if e.get("evidence") else {}),
            })

    places = []
    npc_names = []
    if isinstance(npcs_places_raw, dict):
        for p in npcs_places_raw.get("places") or npcs_places_raw.get("place_names") or []:
            if isinstance(p, dict) and p.get("name"):
                places.append({
                    "fmg_id": p.get("fmg_id") or p.get("id") or 0,
                    "name": str(p["name"]).strip(),
                    "dlc": normalize_dlc(p.get("dlc")),
                })
        for np in npcs_places_raw.get("npcs") or npcs_places_raw.get("npc_names") or []:
            if isinstance(np, dict) and np.get("name"):
                npc_names.append({
                    "fmg_id": np.get("fmg_id") or np.get("id") or 0,
                    "name": str(np["name"]).strip(),
                    "dlc": normalize_dlc(np.get("dlc")),
                })

    return {
        "outer_gods_and_divine_forces": gods,
        "factions_and_orders": factions,
        "regions": regions,
        "lineage_graph": {"nodes": nodes, "edges": edges},
        "places": places,
        "npc_names": npc_names,
    }


def compile_items(raw: Any) -> dict[str, Any]:
    if not raw or not isinstance(raw, dict):
        return {
            "meta": {"total_items": 0, "base_count": 0, "dlc_count": 0, "loading_count": 0, "categories": {}, "sources": []},
            "items": [],
            "loading_screens": [],
        }

    items = []
    categories: dict[str, int] = {}
    base_count = 0
    dlc_count = 0

    for idx, it in enumerate(raw.get("items") or []):
        if not isinstance(it, dict):
            continue
        name = str(it.get("name") or "").strip()
        if not name or name.lower() == "%null%":
            continue
        dlc = "Shadow of the Erdtree" if normalize_dlc(it.get("dlc")) == "Shadow of the Erdtree" else "Base Game"
        if dlc == "Shadow of the Erdtree":
            dlc_count += 1
        else:
            base_count += 1
        cat = str(it.get("category") or "Miscellaneous").strip()
        categories[cat] = categories.get(cat, 0) + 1
        fmg_id = it.get("fmg_id") if it.get("fmg_id") is not None else idx
        iid = str(it.get("id") or f"item_{idx}_{fmg_id}")
        items.append({
            "id": iid,
            "fmg_id": fmg_id,
            "name": name,
            "category": cat,
            "subcategory": str(it.get("subcategory") or cat).strip(),
            "source_table": str(it.get("source_table") or "").strip(),
            "dlc": dlc,
            "info": str(it.get("info") or "").strip(),
            "caption": str(it.get("caption") or "").strip(),
            "related_entities": ensure_str_list(it.get("related_entities")),
        })

    loading_screens = []
    for idx, ls in enumerate(raw.get("loading_screens") or []):
        if not isinstance(ls, dict):
            continue
        title = str(ls.get("title") or "").strip()
        text = str(ls.get("text") or "").strip()
        if not title and not text:
            continue
        dlc = "Shadow of the Erdtree" if normalize_dlc(ls.get("dlc")) == "Shadow of the Erdtree" else "Base Game"
        loading_screens.append({
            "id": str(ls.get("id") or f"load_{idx + 1}"),
            "title": title or f"Loading Screen #{idx + 1}",
            "text": text,
            "dlc": dlc,
        })

    meta_in = raw.get("meta") if isinstance(raw.get("meta"), dict) else {}
    return {
        "meta": {
            "total_items": len(items),
            "base_count": base_count,
            "dlc_count": dlc_count,
            "loading_count": len(loading_screens),
            "categories": categories,
            "sources": ensure_str_list(meta_in.get("sources")),
        },
        "items": items,
        "loading_screens": loading_screens,
    }


def compile_dialogue(raw: Any) -> dict[str, Any]:
    if not raw or not isinstance(raw, dict):
        return {
            "meta": {"total_lines": 0, "base_lines": 0, "dlc_lines": 0, "total_speakers": 0, "sources": []},
            "speakers": [],
        }

    speakers = []
    total_lines = 0
    base_lines = 0
    dlc_lines = 0

    for idx, sp in enumerate(raw.get("speakers") or []):
        if not isinstance(sp, dict):
            continue
        sp_name = str(sp.get("name") or f"Speaker {idx + 1}").strip()
        sp_id = slugify(str(sp.get("speaker_id") or sp.get("id") or sp_name))
        sp_dlc = normalize_dlc(sp.get("dlc"))
        if sp_dlc == "Both":
            sp_dlc = "Base Game"

        sections = []
        sp_line_count = 0
        for sidx, sec in enumerate(sp.get("sections") or []):
            if not isinstance(sec, dict):
                continue
            lines = []
            for lobj in sec.get("lines") or []:
                if not isinstance(lobj, dict):
                    continue
                txt = str(lobj.get("text") or "").strip()
                if not txt or txt.lower() == "%null%":
                    continue
                lines.append({
                    "fmg_id": lobj.get("fmg_id") if lobj.get("fmg_id") is not None else 0,
                    "text": txt,
                    "notes": str(lobj.get("notes") or "").strip(),
                })
            if lines:
                sp_line_count += len(lines)
                sections.append({
                    "section_id": str(sec.get("section_id") or f"{sp_id}_{sidx + 1}"),
                    "context": str(sec.get("context") or sec.get("title") or "Dialogue Sequence").strip(),
                    "lines": lines,
                })

        if sp_line_count == 0:
            continue

        total_lines += sp_line_count
        if sp_dlc == "Shadow of the Erdtree":
            dlc_lines += sp_line_count
        else:
            base_lines += sp_line_count

        speakers.append({
            "speaker_id": sp_id,
            "name": sp_name,
            "title": str(sp.get("title") or "").strip(),
            "dlc": sp_dlc,
            "region": str(sp.get("region") or "").strip(),
            "line_count": sp_line_count,
            "sections": sections,
        })

    meta_in = raw.get("meta") if isinstance(raw.get("meta"), dict) else {}
    return {
        "meta": {
            "total_lines": total_lines,
            "base_lines": base_lines,
            "dlc_lines": dlc_lines,
            "total_speakers": len(speakers),
            "sources": ensure_str_list(meta_in.get("sources")),
        },
        "speakers": speakers,
    }


def build_char_monikers(char: dict[str, Any]) -> tuple[list[re.Pattern[str]], set[str]]:
    """
    Build precise regex patterns and normalized slugs for linking a character
    to items, dialogue speakers, story chapters, and endings without false positives.
    """
    cid = char["id"]
    name = char["name"]
    slugs = {cid, slugify(name)}
    for al in char["aliases"]:
        if al:
            slugs.add(slugify(al))

    phrases: list[str] = []
    # 1. Curated aliases if defined (match exact ID or ID prefix only, avoiding alias-slug bleed)
    for key, cur_list in CURATED_CHAR_ALIASES.items():
        if cid == key or cid.startswith(key + "_"):
            phrases.extend(cur_list)

    # 2. Full character name and cleaned title-stripped name
    phrases.append(name)
    for part in re.split(r"[/()]", name):
        part = part.strip()
        if len(part) >= 4 and part not in GENERIC_PROPER_STOPWORDS:
            phrases.append(part)

    # Strip leading honorifics or trailing epithets after comma / colon
    base_part = re.split(r"[,:]", name)[0].strip()
    if len(base_part) >= 4 and base_part not in GENERIC_PROPER_STOPWORDS:
        phrases.append(base_part)

    for al in char["aliases"]:
        al_clean = al.split("(")[0].strip()
        if len(al_clean) >= 4 and al_clean not in GENERIC_PROPER_STOPWORDS:
            # Guard against relational aliases like 'Renna' on old_snow_witch bleeding onto Ranni
            if cid == "old_snow_witch" and al_clean.lower() in ("renna", "renna the witch"):
                continue
            phrases.append(al_clean)

    # 3. Extract distinctive single-word proper nouns ONLY from the primary subject head
    #    (strip comma/colon/paren tails, 'of X' / 'to X' prepositional tails, and possessive "X's " modifiers
    #    so relational titles like 'Blade of Miquella', 'Red Wolf of Radagon', "Radahn's Beloved Steed",
    #    "Disciple of Okina", "Tanith's Knight", "Godwyn's Wet Nurse" NEVER bleed another character's name!)
    subject_head = re.split(r"[,:/()]", name)[0]
    subject_head = re.split(r"\s+(?:of|to|from|at|in|by|for)\s+", subject_head, maxsplit=1, flags=re.IGNORECASE)[0]
    subject_head = re.sub(r"\b[A-ZÀ-Ý][a-zà-ÿ'’-]*['’]s\s+", " ", subject_head)

    tokens = re.findall(r"[A-ZÀ-Ý][a-zà-ÿ'’-]{3,}", subject_head)
    for tok in tokens:
        clean_tok = tok.split("'")[0].split("’")[0]
        if len(clean_tok) >= 4 and clean_tok not in GENERIC_PROPER_STOPWORDS:
            phrases.append(clean_tok)

    # Deduplicate phrases & compile regexes
    seen_p = set()
    patterns: list[re.Pattern[str]] = []
    for p in phrases:
        p = p.strip()
        if not p or len(p) < 3:
            continue
        pl = p.lower()
        if pl in seen_p:
            continue
        # Never allow a single generic word
        if " " not in p and p in GENERIC_PROPER_STOPWORDS:
            continue
        seen_p.add(pl)
        escaped = re.escape(p).replace(r"\'", "['’]")
        # Multi-word phrases can be case-insensitive; single words case-sensitive to prevent 'Moore' matching 'moor'
        if " " in p or "-" in p or "." in p:
            patterns.append(re.compile(rf"(?<![A-Za-z]){escaped}(?![A-Za-z])", re.IGNORECASE))
        else:
            patterns.append(re.compile(rf"(?<![A-Za-z]){escaped}(?![A-Za-z])"))

    return patterns, slugs


def build_xref(
    story: dict[str, Any],
    characters_bundle: dict[str, Any],
    endings_bundle: dict[str, Any],
    world: dict[str, Any],
    items_bundle: dict[str, Any],
    dialogue_bundle: dict[str, Any],
) -> dict[str, Any]:
    characters = characters_bundle["characters"]
    items = items_bundle["items"]
    speakers = dialogue_bundle["speakers"]
    endings = endings_bundle["endings"]

    char_patterns: dict[str, list[re.Pattern[str]]] = {}
    char_slugs: dict[str, set[str]] = {}
    for ch in characters:
        pats, sls = build_char_monikers(ch)
        char_patterns[ch["id"]] = pats
        char_slugs[ch["id"]] = sls

    # 1. Character <-> Dialogue Speaker linking
    char_to_speakers: dict[str, list[str]] = {ch["id"]: [] for ch in characters}
    speaker_to_chars: dict[str, list[str]] = {sp["speaker_id"]: [] for sp in speakers}

    for sp in speakers:
        sp_id = sp["speaker_id"]
        sp_name = sp["name"]
        sp_slug = slugify(sp_name)
        # Match ONLY against speaker identity (speaker_id and speaker name), never generic descriptive subtitle!
        sp_identity_text = sp_name

        for ch in characters:
            cid = ch["id"]
            matched = False
            # Explicit multi-block, cut-content, and disambiguated speaker mappings
            if cid in ("old_snow_witch", "elden_beast", "red_wolf_of_radagon", "leonard_radahns_steed", "taniths_crucible_knight", "inaba_disciple_of_okina", "fevor_devotee_of_st_trina", "lanya_of_house_hoslow", "yuri_beloved_child"):
                matched = False
            elif cid == "malenia":
                matched = sp_id == "malenia"
            elif cid == "asimi_silver_tear":
                matched = sp_id == "asimi"
            elif cid == "monk_rhico":
                matched = sp_id == "rhico"
            elif cid == "viscount_shanehaight":
                matched = sp_id == "shanehaight"
            elif cid == "redeemer_guilbert":
                matched = sp_id == "guilbert"
            elif cid == "godwyns_wet_nurse":
                matched = sp_id == "finger_reader_crones"
            elif cid in ("d", "d_hunter_of_the_dead", "darian"):
                matched = sp_id in ("d", "d_hunter", "d_hunter_of_the_dead", "darian") or "darian" in sp_name.lower()
            elif cid in ("devin", "devin_beholder_of_death", "d_beholder"):
                matched = sp_id in ("d_beholder", "devin") or "devin" in sp_name.lower()
            elif cid == "tarnished_of_no_renown":
                matched = sp_id in ("player_talk_prompts_base", "player_talk_prompts_dlc", "tarnished_voice_scripts")
            elif cid in ("miquella", "miquella_the_kind"):
                matched = sp_id in ("miquella", "miquellas_crosses", "miquella_cut_abundance")
            elif cid in ("merchant_kale", "kale"):
                matched = sp_id in ("kale", "nomadic_merchants")
            elif sp_id in char_slugs[cid] or sp_slug in char_slugs[cid]:
                matched = True
            else:
                for pat in char_patterns[cid]:
                    if pat.search(sp_identity_text):
                        matched = True
                        break

            if matched:
                if sp_id not in char_to_speakers[cid]:
                    char_to_speakers[cid].append(sp_id)
                if cid not in speaker_to_chars[sp_id]:
                    speaker_to_chars[sp_id].append(cid)

    # 2. Character <-> Items linking
    char_to_items: dict[str, list[str]] = {ch["id"]: [] for ch in characters}
    item_to_chars: dict[str, list[str]] = {}

    item_by_norm_name: dict[str, list[dict[str, Any]]] = {}
    for it in items:
        nl = it["name"].lower().replace("’", "'")
        item_by_norm_name.setdefault(nl, []).append(it)

    # 2a. Explicit associated_items on character dossiers
    for ch in characters:
        cid = ch["id"]
        seen_iids = set()
        for assoc_name in ch["associated_items"]:
            anl = assoc_name.lower().replace("’", "'").strip()
            exact_hits = item_by_norm_name.get(anl, [])
            if exact_hits:
                for hit in exact_hits:
                    if hit["id"] not in seen_iids:
                        seen_iids.add(hit["id"])
                        char_to_items[cid].append(hit["id"])
                        item_to_chars.setdefault(hit["id"], []).append(cid)
            elif len(anl) >= 5:
                # Substring match on item name
                for nl_key, group_items in item_by_norm_name.items():
                    if anl in nl_key or nl_key in anl:
                        for hit in group_items:
                            if hit["id"] not in seen_iids:
                                seen_iids.add(hit["id"])
                                char_to_items[cid].append(hit["id"])
                                item_to_chars.setdefault(hit["id"], []).append(cid)

    # 2b. Scan items (name + info + caption + related_entities) against character monikers
    for it in items:
        iid = it["id"]
        caption_for_xref = it["caption"]
        # Strip generic shop-turn-in boilerplate on Bell Bearings so Twin Maiden Husks link to their core relics rather than all 62 shop bearings
        if it["category"] == "Bell Bearings":
            caption_for_xref = re.sub(
                r"Offer to the Twin Maiden Husks at the Roundtable Hold[^\n]*",
                "",
                caption_for_xref,
                flags=re.IGNORECASE,
            )
        blob = f"{it['name']}\n{it['info']}\n{caption_for_xref}\n{' '.join(it['related_entities'])}"
        rel_slugs = {slugify(r) for r in it["related_entities"]}

        for ch in characters:
            cid = ch["id"]
            if cid in item_to_chars.get(iid, []):
                continue
            if cid == "twin_maiden_husks" and it["category"] == "Bell Bearings":
                continue
            matched = False
            if rel_slugs and (rel_slugs & char_slugs[cid]):
                matched = True
            else:
                for pat in char_patterns[cid]:
                    if pat.search(blob):
                        matched = True
                        break
            if matched:
                char_to_items[cid].append(iid)
                item_to_chars.setdefault(iid, []).append(cid)

    # 3. Character <-> Story Chapters & Mysteries & Endings
    char_to_chapters: dict[str, list[dict[str, str]]] = {ch["id"]: [] for ch in characters}
    char_to_mysteries: dict[str, list[dict[str, str]]] = {ch["id"]: [] for ch in characters}
    char_to_endings: dict[str, list[dict[str, str]]] = {ch["id"]: [] for ch in characters}

    for era in story["eras"]:
        for chap in era["chapters"]:
            chap_blob = f"{chap['title']}\n{' '.join(chap['key_figures'])}\n{chap['content']}"
            kf_slugs = {slugify(k) for k in chap["key_figures"]}
            for ch in characters:
                cid = ch["id"]
                hit = bool(kf_slugs & char_slugs[cid])
                if not hit:
                    for pat in char_patterns[cid]:
                        if pat.search(chap_blob):
                            hit = True
                            break
                if hit:
                    char_to_chapters[cid].append({
                        "era_id": era["id"],
                        "era_label": era["era_label"],
                        "chapter_id": chap["id"],
                        "title": chap["title"],
                    })

    for myst in story["mysteries_resolved"]:
        m_blob = f"{myst['title']}\n{' '.join(myst['key_figures'])}\n{myst['content']}"
        kf_slugs = {slugify(k) for k in myst["key_figures"]}
        for ch in characters:
            cid = ch["id"]
            hit = bool(kf_slugs & char_slugs[cid])
            if not hit:
                for pat in char_patterns[cid]:
                    if pat.search(m_blob):
                        hit = True
                        break
            if hit:
                char_to_mysteries[cid].append({"id": myst["id"], "title": myst["title"]})

    for end in endings:
        t_lines = " ".join(f"{t['speaker']} {t['line']}" for t in end["verbatim_transcript"])
        e_blob = f"{end['name']}\n{end['patron_or_architect']}\n{end['summary']}\n{t_lines}\n{end['translation_and_lore_analysis']}"
        for ch in characters:
            cid = ch["id"]
            for pat in char_patterns[cid]:
                if pat.search(e_blob):
                    char_to_endings[cid].append({"id": end["id"], "name": end["name"]})
                    break

    base_chars = sum(1 for c in characters if c["dlc"] == "Base Game")
    dlc_chars = sum(1 for c in characters if c["dlc"] == "Shadow of the Erdtree")
    both_chars = sum(1 for c in characters if c["dlc"] == "Both")
    total_chapters = sum(len(e["chapters"]) for e in story["eras"])

    # Compact dictionaries (omit empty arrays to keep er_xref.js lean)
    return {
        "meta": {
            "built_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "counts": {
                "items": items_bundle["meta"]["total_items"],
                "base_items": items_bundle["meta"]["base_count"],
                "dlc_items": items_bundle["meta"]["dlc_count"],
                "loading_screens": items_bundle["meta"]["loading_count"],
                "dialogue_lines": dialogue_bundle["meta"]["total_lines"],
                "base_lines": dialogue_bundle["meta"]["base_lines"],
                "dlc_lines": dialogue_bundle["meta"]["dlc_lines"],
                "speakers": dialogue_bundle["meta"]["total_speakers"],
                "characters": len(characters),
                "base_characters": base_chars,
                "dlc_characters": dlc_chars,
                "both_characters": both_chars,
                "eras": len(story["eras"]),
                "chapters": total_chapters,
                "mysteries": len(story["mysteries_resolved"]),
                "endings": len(endings),
                "outer_gods": len(world["outer_gods_and_divine_forces"]),
                "factions": len(world["factions_and_orders"]),
                "regions": len(world["regions"]),
                "lineage_nodes": len(world["lineage_graph"]["nodes"]),
                "lineage_edges": len(world["lineage_graph"]["edges"]),
                "places": len(world["places"]),
                "npc_names": len(world["npc_names"]),
            },
        },
        "char_to_speakers": {k: v for k, v in char_to_speakers.items() if v},
        "speaker_to_chars": {k: v for k, v in speaker_to_chars.items() if v},
        "char_to_items": {k: v for k, v in char_to_items.items() if v},
        "item_to_chars": {k: v for k, v in item_to_chars.items() if v},
        "char_to_chapters": {k: v for k, v in char_to_chapters.items() if v},
        "char_to_mysteries": {k: v for k, v in char_to_mysteries.items() if v},
        "char_to_endings": {k: v for k, v in char_to_endings.items() if v},
    }


def write_js_bundle(out_path: Path, global_var: str, payload: Any) -> int:
    json_str = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    # Escape script-closing tags & JS line separators for 100% browser safety
    json_str = (
        json_str.replace("</script", "<\\/script")
        .replace("</SCRIPT", "<\\/SCRIPT")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )
    js_content = f"/* Auto-generated by scripts/build_site.py — DO NOT EDIT MANUALLY */\nwindow.{global_var}={json_str};\n"
    out_path.write_text(js_content, encoding="utf-8")
    return len(js_content.encode("utf-8"))


def main() -> int:
    t0 = time.perf_counter()
    parser = argparse.ArgumentParser(description="Compile Elden Ring offline JS bundles and cross-references.")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR, help="Input directory containing items/, dialogue/, lore/")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR, help="Output directory for assets/data/*.js bundles")
    parser.add_argument("--strict", action="store_true", help="Exit non-zero if any required source JSON file is missing")
    parser.add_argument("--dry-run", action="store_true", help="Validate without writing output JS bundles")
    args = parser.parse_args()

    data_dir: Path = args.data_dir.resolve()
    out_dir: Path = args.out_dir.resolve()
    if not args.dry_run:
        out_dir.mkdir(parents=True, exist_ok=True)

    warnings: list[str] = []
    items_raw = load_json_optional(data_dir / "items" / "items_master.json", warnings)
    dialogue_raw = load_json_optional(data_dir / "dialogue" / "dialogue_master.json", warnings)
    npcs_places_raw = load_json_optional(data_dir / "dialogue" / "npcs_places.json", [])
    story_raw = load_json_optional(data_dir / "lore" / "story_chronicle.json", warnings)
    endings_raw = load_json_optional(data_dir / "lore" / "endings.json", warnings)
    world_raw = load_json_optional(data_dir / "lore" / "cosmology_factions.json", warnings)
    chars_royals_raw = load_json_optional(data_dir / "lore" / "characters_royals_dlc.json", warnings)
    chars_tarnished_raw = load_json_optional(data_dir / "lore" / "characters_tarnished_world.json", warnings)

    if args.strict and warnings:
        for w in warnings:
            print(f"[ERROR] {w}", file=sys.stderr)
        return 1

    story = compile_story(story_raw)
    characters = compile_characters(chars_royals_raw, chars_tarnished_raw)
    endings = compile_endings(endings_raw)
    world = compile_world(world_raw, npcs_places_raw, characters["characters"])
    items = compile_items(items_raw)
    dialogue = compile_dialogue(dialogue_raw)
    xref = build_xref(story, characters, endings, world, items, dialogue)
    validate(story, characters, world, endings, items, dialogue, xref)

    repo_root = data_dir.parent
    media_dir = data_dir / "media"
    media_valid_ids = {
        "places": {r["id"] for r in world["regions"]},
        "characters": {c["id"] for c in characters["characters"]},
        "items": {i["id"] for i in items["items"]} | {l["id"] for l in items.get("loading_screens", [])},
    }
    media_bundle = {
        "places": {},
        "characters": {},
        "items": {},
        "meta": {"places": 0, "characters": 0, "items": 0, "total_images": 0},
    }
    media_errors: list[str] = []
    for section, valid_set in media_valid_ids.items():
        manifest_paths = sorted(media_dir.glob(f"{section}*.json")) if media_dir.exists() else []
        compiled_section = {}
        for manifest_path in manifest_paths:
            raw_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            entries = raw_manifest.get("entries", {})
            if not isinstance(entries, dict):
                media_errors.append(f"media/{manifest_path.name}: 'entries' must be an object")
                continue
            for entity_id, rec in entries.items():
                if entity_id not in valid_set:
                    media_errors.append(f"media/{manifest_path.name}: unknown entity id '{entity_id}'")
                    continue
                raw_imgs = rec.get("images", []) if isinstance(rec, dict) else rec
                if not isinstance(raw_imgs, list) or not raw_imgs:
                    continue
                norm_imgs = []
                for idx_img, img in enumerate(raw_imgs):
                    rel_file = str(img.get("file", "")).replace("\\", "/").strip()
                    alt = str(img.get("alt", "")).strip()
                    source_url = str(img.get("source_url", "")).strip()
                    if not rel_file:
                        media_errors.append(f"media/{manifest_path.name}:{entity_id}[{idx_img}]: missing 'file'")
                        continue
                    disk_path = repo_root / rel_file
                    if not disk_path.exists() or disk_path.stat().st_size == 0:
                        media_errors.append(f"media/{manifest_path.name}:{entity_id}[{idx_img}]: missing/empty file '{rel_file}'")
                        continue
                    if not alt:
                        media_errors.append(f"media/{manifest_path.name}:{entity_id}[{idx_img}]: missing 'alt'")
                    if not source_url:
                        media_errors.append(f"media/{manifest_path.name}:{entity_id}[{idx_img}]: missing 'source_url'")
                    entry_obj = {
                        "file": rel_file,
                        "alt": alt,
                        "caption": str(img.get("caption", "")).strip(),
                        "game": str(img.get("game", "Elden Ring")).strip(),
                        "source_name": str(img.get("source_name", "")).strip(),
                        "source_url": source_url,
                        "kind": str(img.get("kind", "screenshot")).strip(),
                    }
                    if img.get("label"):
                        entry_obj["label"] = str(img["label"]).strip()
                    if img.get("position"):
                        entry_obj["position"] = str(img["position"]).strip()
                    if img.get("width") and img.get("height"):
                        entry_obj["width"] = int(img["width"])
                        entry_obj["height"] = int(img["height"])
                    norm_imgs.append(entry_obj)
                if norm_imgs:
                    if entity_id in compiled_section:
                        media_errors.append(f"media/{manifest_path.name}: duplicate entity id '{entity_id}'")
                        continue
                    compiled_section[entity_id] = norm_imgs
                    media_bundle["meta"]["total_images"] += len(norm_imgs)
        media_bundle[section] = compiled_section
        media_bundle["meta"][section] = len(compiled_section)

    if media_errors and args.strict:
        for err in media_errors:
            print(f"[MEDIA ERROR] {err}", file=sys.stderr)
        return 1
    elif media_errors:
        for err in media_errors:
            print(f"[MEDIA WARN] {err}", file=sys.stderr)

    if args.dry_run:
        print(
            f"[DRY-RUN OK] {len(characters['characters'])} Characters | "
            f"{len(items['items'])} Items | {len(world['regions'])} Regions | "
            f"Media: {media_bundle['meta']}"
        )
        return 0

    bundles = [
        ("er_media.js", "ER_MEDIA", media_bundle),
        ("er_story.js", "ER_STORY", story),
        ("er_characters.js", "ER_CHARACTERS", characters),
        ("er_endings.js", "ER_ENDINGS", endings),
        ("er_world.js", "ER_WORLD", world),
        ("er_items.js", "ER_ITEMS", items),
        ("er_dialogue.js", "ER_DIALOGUE", dialogue),
        ("er_xref.js", "ER_XREF", xref),
    ]

    total_bytes = 0
    print("=" * 72)
    print(" THE CODEX OF THE ERDTREE & LAND OF SHADOW — STATIC BUNDLE COMPILER")
    print("=" * 72)
    print(f" Data Source : {data_dir}")
    print(f" Output Dir  : {out_dir}")
    print("-" * 72)

    for fname, gvar, data_obj in bundles:
        sz = write_js_bundle(out_dir / fname, gvar, data_obj)
        total_bytes += sz
        print(f"  [OK] {fname:<20} -> window.{gvar:<15} ({sz / 1024:8.1f} KB)")

    counts = xref["meta"]["counts"]
    elapsed = (time.perf_counter() - t0) * 1000.0
    print("-" * 72)
    print(
        f"  Items      : {counts['items']:,} (Base: {counts['base_items']:,} | SotE: {counts['dlc_items']:,} | Loading: {counts['loading_screens']:,})\n"
        f"  Dialogue   : {counts['dialogue_lines']:,} lines across {counts['speakers']:,} speakers (Base: {counts['base_lines']:,} | SotE: {counts['dlc_lines']:,})\n"
        f"  Characters : {counts['characters']:,} dossiers (Base: {counts['base_characters']:,} | SotE: {counts['dlc_characters']:,} | Both: {counts['both_characters']:,})\n"
        f"  Chronicle  : {counts['eras']} eras, {counts['chapters']} chapters, {counts['mysteries']} mysteries, {counts['endings']} endings and epilogues\n"
        f"  World      : {counts['outer_gods']} Outer Gods, {counts['factions']} factions, {counts['regions']} regions, {counts['lineage_nodes']} lineage nodes\n"
        f"  Cross-Refs : {len(xref['char_to_speakers'])} speaker-linked chars, {len(xref['char_to_items'])} item-linked chars"
    )
    if warnings:
        print("-" * 72)
        for w in warnings:
            print(f"  [WARN] {w}")
    print("=" * 72)
    print(f" Compiled {len(bundles)} offline JS bundles ({total_bytes / (1024 * 1024):.2f} MB) in {elapsed:.0f} ms.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
