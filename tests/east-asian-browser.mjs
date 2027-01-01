// Optional integration check. EAST_ASIAN_PLAYWRIGHT points to a local
// Playwright installation with all three browsers, outside the release.
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import path from 'node:path';
import {longText} from './east-asian-fixtures.mjs';

export async function checkBrowser(dir) {
  const pw = createRequire(import.meta.url)(process.env.EAST_ASIAN_PLAYWRIGHT);
  const files = {};
  for (const n of ['long','box','vml','rotate','eq']) {
    const target = path.join(dir,'read-'+n);
    execFileSync('unzip',['-q',path.join(dir,n+'.epub'),'-d',target]);
    files[n] = pathToFileURL(path.join(target,'EPUB/text/ch001.xhtml')).href;
  }
  for (const engine of ['chromium','firefox','webkit']) {
    const browser = await pw[engine].launch();
    try {
      const page = await browser.newPage();
      await page.route(/^https?:/, r => r.abort());
      for (const n of ['box','vml']) {
        await page.goto(files[n]);
        const runs = await page.locator('.docx-textbox .docx-ea-vert').evaluateAll(els =>
          els.map(e => [e.textContent, getComputedStyle(e).textCombineUpright, getComputedStyle(e).transform]));
        assert.deepEqual(runs,[['28','all','none'],['LX','all','none']]);
      }
      await page.goto(files.rotate);
      const sizes = await page.locator('.docx-ea-vert').evaluateAll(els =>
        els.map(e => {const r=e.getBoundingClientRect();return [r.width,r.height]}));
      assert.deepEqual(sizes[3],sizes[4]);
      assert.ok(sizes[3][1] > sizes[3][0]);
      await page.goto(files.eq);
      const rows = page.locator('.docx-eq-stack');
      assert.equal(await rows.textContent(),'松柏长青');
      assert.ok(await rows.evaluate(e => e.firstElementChild.getBoundingClientRect().top <
        e.lastElementChild.getBoundingClientRect().top));
      await page.goto(files.long);
      for (const [width,height] of [[768,960],[390,844],[320,568],[844,390]]) {
        await page.setViewportSize({width,height});
        for (const scale of [100,160]) {
          const result = await page.locator('.docx-section.docx-vertical').evaluate((e,{scale,text}) => {
            document.documentElement.style.fontSize = scale+'%';
            e.scrollLeft = 0;
            const box = e.getBoundingClientRect(), p = e.querySelector('p');
            const range = document.createRange();
            const walker = document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
            const fragments = [];
            for (let n=walker.nextNode();n;n=walker.nextNode()) {
              range.selectNodeContents(n);
              fragments.push(...range.getClientRects());
            }
            const first = fragments[0], middle = fragments[Math.floor(fragments.length/2)];
            const last = fragments.at(-1), max = e.scrollWidth-e.clientWidth;
            const visible = r => r.left-e.scrollLeft>=box.left-1 && r.right-e.scrollLeft<=box.right+1;
            const start = visible(first);
            e.scrollLeft = middle.left - box.left - box.width/2;
            const center = visible(middle);
            e.scrollLeft = -e.scrollWidth;
            const neighbors = [e.previousElementSibling,e.nextElementSibling];
            return {
              complete:p.textContent===text,scrolls:max>0,first:start,middle:center,last:visible(last),
              order:fragments.every((r,i)=>!i||r.left<=fragments[i-1].left+1),
              fits:fragments.every(r=>r.top>=box.top-1&&r.bottom<=box.bottom+1),
              horizontal:neighbors.every(n=>getComputedStyle(n).writingMode==='horizontal-tb'),
              isolated:document.documentElement.scrollWidth===innerWidth && Math.abs(e.scrollLeft+max)<=1,
            };
          },{scale,text:longText});
          for (const [key,ok] of Object.entries(result)) {
            assert.ok(ok,[engine,width,height,scale,key].join(' '));
          }
        }
      }
      console.log('PASS',engine,browser.version(),'textbox, rotation, EQ and 8 long-section layouts');
    } finally {
      await browser.close();
    }
  }
}
