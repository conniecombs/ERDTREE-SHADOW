# The Codex of the Erdtree & Land of Shadow
### *Complete Offline Historical Chronicle, Character Encyclopedia, Verbatim Dialogue Archive & Item Compendium for Elden Ring & Shadow of the Erdtree*

---

## Quick Start (100% Offline — Dual Launch Modes)

This encyclopedia is engineered with **zero external CDN requests** and **zero `fetch()` CORS restrictions**, so it works identically directly from disk or over a local HTTP server:

### Option A — Direct Offline File Open (`file:///`)
Double-click **`R:\EldenRing\index.html`** in Explorer or open:
```text
file:///R:/EldenRing/index.html
```
in any modern browser (Edge, Chrome, Firefox, Brave). All datasets load synchronously via pre-compiled `<script src="assets/data/*.js">` shards.

### Option B — Local Archive HTTP Server (`http://localhost:8080`)
Run either launcher in `R:\EldenRing\`:
```powershell
.\start-server.ps1
# Optional flags:
#   .\start-server.ps1 -Port 8090 -NoBrowser -Rebuild
```
or double-click **`start-server.bat`**.

---

## Recompiling Static Bundles (`scripts/build_site.py`)

Whenever any canonical JSON dataset inside `R:\EldenRing\data\` is updated, recompile the offline JavaScript bundles and cross-reference index (`ER_XREF`) with:

```powershell
python R:\EldenRing\scripts\build_site.py --strict
```

### Compiler Pipeline (`data/` → `assets/data/`)
| Canonical Source JSON (`R:\EldenRing\data\`) | Generated JS Bundle (`assets\data\`) | Global Object |
| :--- | :--- | :--- |
| `lore\story_chronicle.json` | `er_story.js` | `window.ER_STORY` |
| `lore\characters_royals_dlc.json` + `lore\characters_tarnished_world.json` | `er_characters.js` | `window.ER_CHARACTERS` |
| `lore\endings.json` | `er_endings.js` | `window.ER_ENDINGS` |
| `lore\cosmology_factions.json` + `dialogue\npcs_places.json` | `er_world.js` | `window.ER_WORLD` |
| `items\items_master.json` | `er_items.js` | `window.ER_ITEMS` |
| `dialogue\dialogue_master.json` | `er_dialogue.js` | `window.ER_DIALOGUE` |
| *Automated Cross-Reference Graph* | `er_xref.js` | `window.ER_XREF` |

---

## Interactive Sections & Hash Deep Links

- **`#overview`** — Live archive metrics, continuity notes, and visual portals across all nine archives.
- **`#story`** — Book-reader Master Chronicle across all **7 Historical Eras**, milestone timelines, sticky chapter table of contents, and clickable primary-source citation chips.
- **`#mysteries`** — Scholarly evidentiary resolutions to Elden Ring's central mysteries (*Radagon is Marika*, *Metyr & the Silent Greater Will*, *Shaman Village*, *Miquella's Vow*, *Messmer & Melina*, *Gloam-Eyed Queen*, and more).
- **`#characters`** — Filterable encyclopedia of every deity, demigod, sovereign beast, Tarnished, quest NPC, spirit hero, and *Shadow of the Erdtree* figure—complete with linked **Verbatim Dialogue** and **Linked Items** tabs.
- **`#lineage`** — Interactive pan-and-zoom SVG genealogy visualizer mapping royal bloodlines, consorts, shared vessels, divested selves, and Outer Gods.
- **`#endings`** — Comparison matrix, interactive unlock checklists, verbatim transcripts, and Japanese-vs-English localization analysis for all Base Game endings, Surviving-Melina Frenzied Flame variant, and *Shadow of the Erdtree* finale.
- **`#dialogue`** — Complete verbatim `TalkMsg` & cutscene subtitle explorer organized by speaker and encounter section, with cross-speaker quote search, FMG IDs, and one-click formatted citations.
- **`#items`** — Complete verbatim compendium of weapons, armor, talismans, sorceries, incantations, spirit ashes, ashes of war, skills, remembrances, key items, consumables, materials, and loading screens.
- **`#world`** — Tabbed atlas of Outer Gods & Divine Forces, Factions & Orders, and Geographic Regions & Subregions.
- **`#search`** (`Ctrl+K` or `/`) — Sub-50ms global faceted search across all archives with Base Game vs. *Shadow of the Erdtree* filters and highlighted `<mark>` excerpts.
