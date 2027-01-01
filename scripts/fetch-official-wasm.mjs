#!/usr/bin/env node
// Fetch the locked official comparison engine without replacing the patched build.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repoRoot, sha256File } from '../packages/conversion-contract/index.mjs';

const root = repoRoot();
const lock = JSON.parse(fs.readFileSync(path.join(root, 'build-lock.json'), 'utf8'));
const asset = lock.pandocWasmOfficial;
const destination = path.join(root, asset.distPath);
if (fs.existsSync(destination) && sha256File(destination) === asset.wasmSha256) {
  console.log(`Verified ${destination} ${asset.wasmSha256}`);
} else {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-official-'));
  try {
    const archive = path.join(scratch, asset.assetName);
    execFileSync('curl', ['-fL', '--retry', '3', '-o', archive, asset.zipUrl], { stdio: 'inherit' });
    if (sha256File(archive) !== asset.zipSha256) throw new Error('Official archive hash mismatch');
    const entries = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim().split('\n');
    const candidates = entries.filter(name => /(^|\/)pandoc\.wasm$/.test(name));
    if (candidates.length !== 1) throw new Error('Official archive has ambiguous WASM entries');
    const binary = execFileSync('unzip', ['-p', archive, candidates[0]], { maxBuffer: 256 * 1024 * 1024 });
    const staged = path.join(scratch, 'pandoc.wasm');
    fs.writeFileSync(staged, binary);
    if (sha256File(staged) !== asset.wasmSha256) throw new Error('Official WASM hash mismatch');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(staged, destination);
    console.log(`Fetched ${destination} ${asset.wasmSha256}`);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
