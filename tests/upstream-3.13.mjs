// Compare real WASM engines for upstream behavior touched by the port.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {repoRoot, findWasmtime, runPandocWasm, sha256File} from '../packages/conversion-contract/index.mjs';

const root = repoRoot();
const fixtureDir = path.join(root, 'tests/fixtures/upstream-3.13');
const inventory = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'manifest.json')));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'build-lock.json')));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dist/manifest.json')));
const engines = {
  official: path.join(root, lock.pandocWasmOfficial.distPath),
  patched: path.join(root, 'dist/pandoc.wasm'),
};
assert.equal(sha256File(engines.official), lock.pandocWasmOfficial.wasmSha256);
assert.equal(sha256File(engines.patched), manifest.sha256);
const wasmtime = findWasmtime();
assert.ok(wasmtime, 'WASM acceptance requires Wasmtime');
const results = [];
for (const fixture of inventory.files) {
  const source = path.join(fixtureDir, fixture.file);
  assert.equal(sha256File(source), fixture.sha256);
  const modes = fixture.file.startsWith('track_changes') ? ['accept', 'reject', 'all'] : ['accept'];
  for (const revision of modes) {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-313-regression-'));
    try {
      fs.copyFileSync(source, path.join(scratch, 'input.docx'));
      const asts = {};
      for (const [name, wasmPath] of Object.entries(engines)) {
        const run = runPandocWasm({wasmPath, wasmtime, workDir: scratch,
          guestArgs: ['input.docx', '-f', 'docx', '-t', 'json', `--track-changes=${revision}`, '-o', `${name}.json`],
          stdio: ['ignore', 'pipe', 'pipe']});
        assert.equal(run.status, 0, `${name}: ${run.stderr}`);
        asts[name] = JSON.parse(fs.readFileSync(path.join(scratch, `${name}.json`)));
      }
      assert.deepEqual(asts.patched, asts.official, `${fixture.file} (${revision}) lost upstream behavior`);
      results.push({fixture: fixture.file, revision, status: 'passed'});
      console.log('PASS', fixture.file, revision);
    } finally { fs.rmSync(scratch, {recursive: true, force: true}); }
  }
}
fs.mkdirSync(path.join(root, 'test-results'), {recursive: true});
fs.writeFileSync(path.join(root, 'test-results/upstream-3.13.json'), JSON.stringify({
  version: manifest.pandocTag, sha256: manifest.sha256,
  officialSha256: lock.pandocWasmOfficial.wasmSha256, results,
}, null, 2) + '\n');
