# Cat checkpoint capacity audit (read-only)

The tool in this directory calculates storage use and checks linkage in an independently exported inventory. It does **not** schedule anything, connect to Google, alter a pointer, write an archive, or propose deleting a file. Keep all recovery points, hourly replay frames, independent archives and unpublished writes. This first pass deliberately emits `PRESERVE_ALL`, even when every check succeeds. The old prune operation is not part of this tool.

## Run

- Node.js 18 or newer: `node --test tools/cat-ops/retention-plan.test.cjs`
- Using a **private** exported JSON file: `node tools/cat-ops/retention-plan.cjs < private-inventory.json`
- Never commit exports or attach them to a public issue. The summary includes no Drive IDs, hashes, raw checkpoint content, weather values, recipient identifiers, credentials or tokens.

## Input contract

- `checkedAt`: scan timestamp, integer Unix milliseconds.
- `inventoryComplete`: true only when all Drive pages were read and the inventory represents one stable head. If the authorized owner session cannot read the authoritative pointer or it changes during collection, omit `authoritativeHead` and set this false. Never infer the pointer from file names or the most recently created row.
- `authoritativeHead`: exact reference as configured by the hourly writer, `{fileId, at, hour, sha256}`. Do not change it.
- `rows`: scoped checkpoint files only, each with those fields and `name`, `sizeBytes`, `parent` (same reference structure or null), and `verified`. Set verified to true only if a read-only collector decoded the saved object and independently verified its declared checksum using the production serialization/hash rule; matching references alone is not sufficient. Keep duplicate rows in the input so the scan can flag them. Do not export full payloads as part of this inventory.
- `additionalPins`: optional IDs of operator-protected recovery points; never read unrelated files just to enumerate pins.

Repeat from an authorized read-only location; compare head age, gaps, capacity and execution latency. A 30-day estimate is a fixed-volume projection based on 24 verified hours, not a guarantee or an observed monthly quota; cumulative ledgers can change per-file size. The next safe improvement is a private catalog and a separately tested, lossless copy/export plan. Run restore verification against a copy in isolation before even considering storage placement changes. Never run the legacy writer while hourly progression is paused.
