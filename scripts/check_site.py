"""Read-only tests for the generated Erdtree text archive. Uses only the standard library."""

import json
from pathlib import Path

if __package__:
    from .evidence import validate
else:
    from evidence import validate

ROOT = Path(__file__).resolve().parents[1]


def bundle(name):
    text = (ROOT / "assets" / "data" / ("er_" + name + ".js")).read_text(encoding="utf-8")
    marker = "window.ER_" + name.upper() + "="
    return json.loads(text.split(marker, 1)[1].strip().removesuffix(";"))


def check():
    story, characters, world, endings, items, dialogue, xref = map(
        bundle, ("story", "characters", "world", "endings", "items", "dialogue", "xref")
    )
    validate(story, characters, world, endings, items, dialogue, xref)
    pages = [ch for era in story["eras"] for ch in era["chapters"]]
    assert all(ch.get("dlc") in {"Both", "Base Game", "Shadow of the Erdtree"} for ch in pages)
    pages += story["mysteries_resolved"] + endings["endings"] + world["factions_and_orders"] + world["regions"]
    by_id = {p["id"]: p for p in pages}
    # One record per reported occurrence. A scene may appear on several pages.
    fixes = {
        "era3_ch2_war_against_the_giants": [100104030],
        "era3_ch5_destined_death_and_long_march": [100041010, 100044010],
        "era4_ch1_radagon_recall_and_fundamentalism": [100103010],
        "era4_ch5_empyrean_shadows_and_marikas_ultimatum": [100101010],
        "era5_ch2_deathroot_and_breaking_of_the_ring": [100102010],
        "mystery_radagon_is_marika": [100102010],
        "mystery_miquella_vow_radahn_aeonia": [21041000],
        "golden_order_leyndell": [100045010],
        "tarnished_roundtable_hold": [100044010],
        "disciples_of_frenzied_flame": [310054000],
        "altus_plateau": [100103010],
        "age_of_fracture": [100044020],
    }
    for page_id, starts in fixes.items():
        for first in starts:
            speaker = {21041000: "miquella", 310054000: "hyetta"}.get(first, "marika")
            assert any(c.get("speaker_id") == speaker and c["line_ids"][0] == first
                       for c in by_id[page_id]["citations"]), (page_id, first)

    # The expansion's opening and transition are separate scenes, with a separate unused text variant.
    scenes = by_id["sote_age_of_compassion_finale"]["verbatim_transcript"]
    assert [s["line_ids"][0] for s in scenes] == [21041000, 21050050, 21020000]
    lines = {ln["fmg_id"]: ln for sp in dialogue["speakers"] if sp["speaker_id"] == "miquella"
             for section in sp["sections"] for ln in section["lines"]}
    assert lines[21050000]["cut"] and not lines[21050050].get("cut")
    assert {"arts_100", "weapon_3090000", "goods_2008021"} <= {i["id"] for i in items["items"]}
    assert by_id["mystery_messmer_melina_sibling_fire"]["evidence"] == "Strongly supported"
    print("Passed citation regression, speaker attribution, scene, item and chapter checks.")


if __name__ == "__main__":
    check()
