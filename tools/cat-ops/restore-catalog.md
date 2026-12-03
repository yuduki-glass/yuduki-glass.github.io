# Checkpoint catalog and isolated restore qualification

Run `node --test tools/cat-ops/restore-catalog.test.cjs`. To examine a privately exported inventory, run `node tools/cat-ops/restore-catalog.cjs < private-checkpoints.json`. The command reads stdin and emits a redacted summary to stdout. It has no network client, writes no files, makes no persistence changes, and never restores anything.

Input JSON:
- `files`: an array, each entry containing `fileId`, exact saved file `name`, and unmodified UTF-8 file content (as the string `raw`).
- `inventoryComplete`: true only after reading all pages of the scoped hourly folder.
- `authoritativeHead`: optional exact owner-verified pointer tuple `{fileId,at,hour,sha256}`. Omit it if unavailable or if it changes during export. No pointer means preview only, even when the newest file and every parent match.

The catalog verifies filename/timestamp, pack format, inner payload checksum, outer canonical checkpoint checksum, the ten fixed IDs, and exact hourly references back to the root. It reports duplicate IDs or hours, missing/mismatched links, corrupt files, and whether a complete operator-verified candidate is eligible for a restore test in isolation. The output includes no file identifiers, hashes, payloads or cats' individual data. An eligible result is **not** approval or evidence of a restore. Keep all originals. Never commit this private input or expose it to public services.

## Operator sequence

1. Use the owner-authorized read-only connection to export only the scoped files and the existing pointer. Verify it against a second read before trusting it; strip unrelated data and secrets. No owner session or unstable pointer: continue with preview only.
2. Run the catalog. Preserve all files, including duplicates and unknown/off-chain rows. Do not enable any legacy cleanup that trashes files.
3. If eligible and separately authorized, verify an isolated copy in an existing private test location: restore only there, start no trigger and send no LINE, then compare the staged checkpoint's checksum, timestamp and ten IDs against the chosen reference. Do not change any production pointer. Zero deltas in serialized state are the acceptance criterion.
4. Long-term organization is an indexed catalog plus private copies, not mutation of the production history. Actual copy placement or ongoing scheduled collection needs an owner-authorized destination and explicit operational setup.
