import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xp-objects-'));
try {
  for (const name of ['C08-图片与绘图', 'C09-图表']) {
    const file = path.join(dir, name + '.epub');
    execFileSync(process.execPath, ['packages/cli/pandoc-plus.mjs', 'probe/' + name + '.docx',
      '--engine=wasm', '-o', file, '--report=' + file + '.report'], { stdio: 'pipe' });
    const html = execFileSync('unzip', ['-p', file, 'EPUB/text/*.xhtml'], { encoding: 'utf8', maxBuffer: 16 << 20 });
    if (name.startsWith('C08')) {
      assert.match(html, /left:-15\.385%;top:-11\.765%;width:153\.846%;height:117\.647%/);
    } else {
      assert.equal(html.match(/class="docx-drawing-svg docx-chart-svg"/g)?.length, 7);
      assert.doesNotMatch(html, /data-docx-chart-id/);
    }
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
