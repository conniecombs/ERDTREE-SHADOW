"""Validate stable primary sources before writing any offline bundles."""
from __future__ import annotations

import re
import unicodedata
from collections import Counter

UNUSED = re.compile(r"\b(?:cut(?!\s+scene)|unused|early draft|prototype|unreleased|removed dialogue)\b", re.I)
VERDICTS = {"Confirmed", "Strongly supported", "Interpretation", "Unresolved"}


def normalize(text):
    """Allow punctuation and layout differences, but preserve all words and digits."""
    return " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).casefold()))


def validate(story, characters, world, endings, items, dialogue, xref):
    def require(ok, message):
        if not ok:
            raise ValueError(message)

    records = {it["id"]: it for it in items["items"]}
    require(len(records) == len(items["items"]), "Duplicate item ID")
    speakers = {}
    for speaker in dialogue["speakers"]:
        groups = {}
        speakers[speaker["speaker_id"]] = groups
        for section in speaker["sections"]:
            for i, line in enumerate(section["lines"]):
                lid = line["fmg_id"]
                require(lid not in groups, f"Duplicate dialogue ID {speaker['speaker_id']}/{lid}")
                groups[lid] = (section, i)
                if UNUSED.search(" ".join((speaker["name"], section["context"], line["notes"]))):
                    line["cut"] = True
    for entry in story["mysteries_resolved"]:
        require(entry["evidence"] in VERDICTS and entry["answer_short"] and entry["reading"],
                f"Missing conclusion or competing reading for {entry['id']}")
    pages = [chapter for era in story["eras"] for chapter in era["chapters"]]
    pages.extend(story["mysteries_resolved"])
    pages.extend(endings["endings"])
    for key in ("outer_gods_and_divine_forces", "factions_and_orders", "regions"):
        pages.extend(world[key])
    totals = Counter()

    def excerpt(record, context):
        sid = record.get("speaker_id")
        ids = record.get("line_ids", [])
        lines = speakers.get(sid, {})
        require(ids and all(i in lines for i in ids), f"Missing dialogue reference {context} {sid}/{ids}")
        section, first = lines[ids[0]]
        selected = section["lines"][first:first + len(ids)]
        require([ln["fmg_id"] for ln in selected] == ids, f"Nonconsecutive lines {context} {ids}")
        record["scene"] = section["context"]
        record["cut"] = any(line.get("cut") for line in selected)
        return " ".join(line["text"] for line in selected)

    for page in pages:
        for citation in page["citations"]:
            context = f"{page['id']} / {citation['source']}"
            if citation["type"] == "item":
                item = records.get(citation.get("item_id"))
                require(item and normalize(item["name"]) == normalize(citation["source"]),
                        f"Missing or mislabeled item {context}")
                text = item["caption"] + " " + item["info"]
            else:
                text = excerpt(citation, context)
            quote = normalize(citation["quote"])
            require(quote and quote in normalize(text), f"Quoted text differs from the selected source {context}")
            totals[citation["type"]] += 1
    kinds = Counter(entry["kind"] for entry in endings["endings"])
    require(kinds == {"ending": 6, "variant": 1, "expansion": 1}, "Check conclusion types")
    for entry in endings["endings"]:
        if entry["kind"] == "expansion":
            for speech in entry["verbatim_transcript"]:
                text = excerpt(speech, entry["id"])
                require(not speech["cut"] and text == speech["line"], "Check the expansion transcript")
    for links, valid in (("char_to_items", records), ("char_to_speakers", speakers)):
        for cid, ids in xref[links].items():
            require(all(i in valid for i in ids), f"Broken {links} reference for {cid}")
    dossiers = {c["id"] for c in characters["characters"]}
    for node in world["lineage_graph"]["nodes"]:
        require(not node["char_id"] or node["char_id"] in dossiers, f"Unknown figure {node['id']}")
    print(f"Verified {totals['item']} item and {totals['dialogue']} dialogue references.")
