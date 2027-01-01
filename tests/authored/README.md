# Authored golden samples (not in this repository yet)

Taskbook §10.3 requires **at least 10** controlled author goldens: files saved from a real editor (Word / compatible), then reviewed. They cover academic mixed scripts, themes, tables, OMML, and footnotes.

Those 10 files are **not in-repo** until an author provides them. This directory is the drop point.

## What belongs here

- Real `.docx` packages written and saved by an editor (not the synthetic factory in `scripts/make-fixtures.mjs`).
- A short review note per file: editor/version, which catalog IDs it supports, and any Word-specific markup that the synthetic fixtures cannot honestly claim.
- Matching entries under `tests/expected/` only after human review. Do not generate those expected files by running the converter.

## What does not belong here

- Output of `node scripts/make-fixtures.mjs` (that goes to `tests/fixtures/<ID>/`).
- User private corpora (those stay off-repo; `scripts/test-corpus.mjs` reports `not-run` when the local directory is absent).
- Browser screenshots or visual rendering claims.

## Suggested coverage once provided

| Slot | Intended contents | Related IDs |
| --- | --- | --- |
| 01 | Academic mixed CJK/Latin with theme fonts | FONT-04, FONT-01, REG-01 |
| 02 | Office theme + tint/shade runs whose `w:val` cache matches the file | COLOR-04, COLOR-05 (author confirmation) |
| 03 | Table style with first row/column and banding | ST-12, ST-13 |
| 04 | Numbered list with distinct marker vs body rPr | ST-08 |
| 05 | Footnotes/endnotes with styles | ST-15, REG-03 |
| 06 | OMML inline + display math | REG-04, REG-05, SIZE-10 |
| 07 | Headings + custom paragraph styles | REG-01 |
| 08 | Hyperlinks, bookmarks, adjacent same-font spans | FONT-12, REG-11 |
| 09 | Highlight / shading / revision marks | COLOR-10, COLOR-12, REG-12 |
| 10 | Embedded image + caption | COLOR-13, REG-10 |

Until those files arrive, P0 synthetic packages in `tests/fixtures/` plus independent `tests/expected/*.json` are the in-repo material. Authored-golden cases must be reported as `not-run` / `not-evaluated`, not as passed.
