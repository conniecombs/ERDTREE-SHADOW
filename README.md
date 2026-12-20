# The Codex of the Erdtree & Shadow

This archive covers Elden Ring and Shadow of the Erdtree. Read the chronicle or compare the English text records with the interpretations in the mysteries. A citation identifies the item or speaker and, for dialogue, its game text IDs (FMG). Some dialogue groups also contain choices, inscriptions, draft material and event prompts. The unused text filter follows the supplied annotations. Untagged lines may still need verification.

## Open the archive

Open **index.html** directly, or run **start-server.bat** from this folder. The text, search index, lineage chart and bundled images work offline. External trailers need a connection.

Use **Tools** to switch archives, manage spoilers or enter reading mode. Notes, reading history, bookmarks and comparisons stay in this browser. Export your library before clearing site data. Browsers may isolate storage between separate local files or between disk and HTTP.

## Direct links

Append a route to the URL of this codex.

| Route | Destination |
| --- | --- |
| #story/era_3_age_of_plenty_conquests/era3_ch2_war_against_the_giants | Chapter III.2 |
| #mysteries/mystery_messmer_melina_sibling_fire | The unnamed sister |
| #dialogue/marika/100102010 | Marika’s echo via Melina |
| #dialogue?cut=only | Unused and draft text |
| #items/weapon_3090000 | Dark Moon Greatsword |
| #items/arts_100 | Lion’s Claw weapon skill |
| #search?q=Ranni&type=Characters | A filtered search |

Press Ctrl+K or / to search. Escape closes an open panel. Browser Back restores the reading position when returning from an item opened in an essay.

## Rebuild and check

Use Python 3.10 or newer. From the codex folder run

~~~powershell
python scripts/build_site.py --strict
python scripts/check_site.py
~~~

Edit the JSON under **data/**. The compiler writes JavaScript bundles and a cross-reference index under **assets/data/**. Each primary item citation must carry an item_id. Each dialogue citation must carry a speaker_id and a consecutive line_ids array from one scene. The build checks the quoted words against that source before writing bundles. Whitespace and punctuation differences are allowed. Changes to release classifications, dialogue assignments or plot interpretations still require editorial review.

The read-only check also covers the thirteen previously misdirected or truncated citations, selected direct item IDs, the distinction between the two final battle phases and the source labels used by spoiler controls.
