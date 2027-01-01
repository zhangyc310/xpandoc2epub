# WASM performance baseline

PERF-06 compares S/M/L medians on the **locked host** against `baseline.json`.

- Engine is always `dist/pandoc.wasm` + pinned Wasmtime. Native `pandoc` is never a comparator.
- Each size is 5 runs; the stored number is the median wall-clock and the peak RSS.
- Pass if measured median ≤ `max(baseline × 2.5, baseline + 2000ms)` and RSS ≤ baseline × 2.5.
- Recapture after the gate WASM hash changes: `node scripts/capture-perf-baseline.mjs`.
