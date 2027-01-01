// End-to-end: actual release WASM -> reader AST -> Lua -> EPUB3.
// Set EPUBCHECK_JAR to validate each generated package with EPUBCheck.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {JSDOM} from 'jsdom';
import {buildDocx, fixtures, longText} from './east-asian-fixtures.mjs';

const vertical = new Set(['book','volume','multi','emptyTail','blankHead','verticalImage','verticalTable','explicit']);
export const cases = [...Object.keys(fixtures),'explicit'];

function attrs(blocks, cls) {
  const results = [];
  JSON.stringify(blocks, (_,node) => {
    if (node?.t === 'Span' && node.c[0][1].includes(cls)) results.push(Object.fromEntries(node.c[0][2]));
    return node;
  });
  return results;
}

export function verify(dir, name) {
  const report = file => JSON.parse(fs.readFileSync(path.join(dir,'report-'+name,file+'.json')));
  const src = report('source'), norm = report('normalized');
  const raw = JSON.stringify(src.blocks);
  const read = entry => execFileSync('unzip',['-p',path.join(dir,name+'.epub'),entry],{encoding:'utf8'});
  const xml = s => new JSDOM(s,{contentType:'application/xhtml+xml'}).window.document;
  const chapter = read('EPUB/text/ch001.xhtml'), doc = xml(chapter);
  const spine = xml(read('EPUB/content.opf')).querySelector('spine');
  const css = read('EPUB/styles/*.css');
  const all = selector => [...doc.querySelectorAll(selector)];
  const texts = selector => all(selector).map(e=>e.textContent);
  const codes = report('diagnostics').events.map(e=>e.code);
  const sections = src.meta['docx-style-source'].c.sections.c.map(s=>s.c);
  const active = sections.map(s=>s.hasBody?.c);
  assert.ok(src.blocks.length && norm.blocks.length);
  assert.doesNotMatch(chapter,/data-docx-|<script/);
  assert.equal(spine.getAttribute('page-progression-direction'),
    name === 'explicit' ? 'ltr' : vertical.has(name) ? 'rtl' : null);
  assert.equal(!!doc.querySelector('.docx-book-vertical'),vertical.has(name));
  assert.doesNotMatch(css,/(?:^|[;{])\s*direction:\s*rtl/);
  if (vertical.has(name)) {
    assert.equal(norm.meta['page-progression-direction'].c,'rtl');
    assert.deepEqual(sections.filter(s=>s.hasBody.c).map(s=>s.textDirection.c),
      name === 'multi' ? ['tbRl','tbRl'] : ['tbRl']);
    assert.match(css,/html:has\(\.docx-book-vertical\)/);
  }
  switch(name) {
    case 'eq': {
      const fields = attrs(src.blocks,'docx-field').filter(a=>a['data-docx-field']==='EQ');
      const get = (i,key) => fields[i]['data-docx-eq-'+key];
      assert.deepEqual(fields.map((_,i)=>get(i,'kind')),['enclosure','enclosure','stack','enclosure',
        'unsupported','unsupported','nested','unsupported','unsupported','unsupported','limit','enclosure']);
      assert.equal(JSON.parse(get(0,'runs')).length,4);
      assert.deepEqual([get(0,'frame-sz'),get(0,'frame-position'),get(1,'inner-sz'),get(1,'inner-position')],
        ['34','-5','13','2']);
      assert.deepEqual([get(2,'top-offset'),get(2,'bottom-offset')],['6','3']);
      assert.deepEqual(texts('.docx-eq-square.docx-eq-large'),['星']);
      assert.deepEqual(texts('.docx-eq-diamond.docx-eq-shrink'),['7']);
      assert.deepEqual(texts('.docx-eq-triangle'),['天']);
      assert.deepEqual(texts('.docx-eq-stack > span'),['松柏','长青']);
      assert.match(css,/\.docx-eq-top::after\s*\{\s*content:\s*"\\A"/);
      assert.deepEqual(texts('.docx-eq-cache'),['已有结果','分数缓存']);
      assert.equal(all('.docx-eq-fallback').length,6);
      assert.equal(codes.filter(c=>c==='DOCX_EQ_UNSUPPORTED').length,6);
      assert.ok(codes.includes('DOCX_EQ_CACHED'));
      assert.equal(all('math,svg,img,.docx-field').length,0);
      assert.doesNotMatch(chapter,/instrText|&lt;script|\\o\\ac/);
      break;
    }
    case 'width':
      assert.match(raw,/data-docx-ea-combine/);
      assert.deepEqual(texts('.docx-ea-row'),[
        'ＡＢ','汉字','１２','34','ﾊﾝ','字','简，','a!文','a\u0301b','c','👩‍🔬研','究',
        '😀','ab','甲乙','丙','①汉','a','❤️','xy','ABCD','双行','同','一','不','同',
        '段','落','前','后','分','开','峰回','路转','a\u0301b','c','X','Y']);
      assert.deepEqual(texts('.docx-ea-fallback'),['短','甲 乙']);
      assert.equal(codes.filter(c=>c==='DOCX_COMBINE_FALLBACK').length,2);
      assert.deepEqual(texts('.docx-ea-bracket'),['(',')']);
      assert.match(doc.querySelector('.docx-ea-bracket').getAttribute('style'),/scaleY/);
      assert.equal(doc.querySelector('.docx-ea-row strong').textContent,'ABCD');
      assert.match(css,/#C01234/i);
      assert.equal(texts('p')[10],'{ABCD双行}');
      assert.equal(texts('p')[13],'(前后)[分开]');
      assert.doesNotMatch(doc.body.textContent,/隐藏/);
      break;
    case 'angle':
      assert.match(raw,/combineBrackets","angle/);
      assert.deepEqual(texts('.docx-ea-combine'),['<山川湖海>','(上下齐平)','[春夏秋冬]','{天南地北}','东南西北']);
      assert.match(chapter,/&lt;.*&gt;/);
      break;
    case 'rotate':
      assert.match(raw,/vertCompress","1/);
      assert.match(raw,/vertCompress","0/);
      assert.deepEqual(texts('.docx-ea-vert'),['12','05','AB','2026','2026']);
      assert.deepEqual(texts('.docx-ea-combine'),['[组合优先]']);
      assert.equal(texts('p')[2],'普通[组合优先]');
      assert.match(css,/rotate\(180deg\)/);
      assert.match(css,/@supports \(writing-mode: sideways-lr\)/);
      break;
    case 'box': case 'vml':
      assert.equal(raw.match(/data-docx-ea-vert"/g)?.length,2);
      assert.deepEqual(texts('.docx-textbox.docx-vertical .docx-ea-vert'),['28','LX']);
      assert.equal(texts('.docx-textbox')[0],'框内日期为28日，编号LX，普通 Latin 与 123 随列排列。');
      assert.equal(all('.docx-vml-box').length,name==='vml'?1:0);
      assert.match(css,/text-combine-upright: all/);
      break;
    case 'mixed': case 'long':
      assert.deepEqual(active,[true,true,true]);
      assert.deepEqual(texts('.docx-vertical p'),[name==='long'?longText:'局部竖排短文，自上而下，从右向左。']);
      assert.equal(texts('p')[0],'横排开头保持正常。');
      assert.equal(texts('p').at(-1),'横排结尾仍可继续阅读。');
      assert.match(css,/\.calibre-viewer-paginated .*::-webkit-scrollbar-thumb/);
      break;
    case 'emptyTail': assert.deepEqual(active,[true,false]); break;
    case 'blankHead': assert.deepEqual(active,[false,true]); break;
    case 'volume': assert.deepEqual(texts('.docx-book-vertical p'),[longText]); break;
    case 'multi': assert.equal(all('.docx-book-vertical').length,2); break;
    case 'other': assert.equal(sections[1].textDirection.c,'tbLrV'); break;
    case 'unknown':
      assert.ok(active.every(a=>a===undefined));
      assert.ok(texts('p').includes('缺末节信息'));
      break;
    case 'image': case 'verticalImage':
      assert.match(raw,/"Image"/);
      assert.equal(all('img').length,1);
      assert.equal(active[0],true);
      break;
    case 'table': case 'verticalTable':
      assert.match(raw,/"Table"/);
      assert.equal(all('table').length,1);
      assert.equal(active[0],true);
      break;
    case 'horizontal':
      assert.match(raw,/横排段落/);
      assert.deepEqual(texts('p'),['横排段落']);
      assert.equal(all('.docx-vertical').length,0);
      break;
    case 'book': case 'explicit':
      assert.deepEqual(texts('.docx-book-vertical .docx-ea-vert'),['08','27']);
      break;
    default: assert.fail('Missing case '+name);
  }
  console.log('PASS',name);
}

function verifySecondPass(dir) {
  const file = path.join(dir,'report-width','normalized.json');
  fs.cpSync('filters',path.join(dir,'filters'),{recursive:true});
  execFileSync(process.execPath, ['packages/wasm-runner/pandoc-wasm-run.mjs','--dir',dir,'--',
    'report-width/normalized.json','-f','json','-t','json','--lua-filter=filters/docx-style.lua','-o','again.json']);
  const original = JSON.parse(fs.readFileSync(file)).blocks;
  const again = JSON.parse(fs.readFileSync(path.join(dir,'again.json'))).blocks;
  // Lua maps do not promise insertion order. Preserve all key/value pairs.
  const canonical = blocks => JSON.parse(JSON.stringify(blocks, (_,node) => {
    if (node?.t === 'Span') node.c[0][2].sort(([a],[b]) => a.localeCompare(b));
    return node;
  }));
  assert.deepEqual(canonical(again), canonical(original));
  console.log('PASS repeated style filter on grouped runs');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'xp-east-asian-'));
  try {
    for (const name of cases) {
      const input = path.join(dir,name+'.docx'), output = path.join(dir,name+'.epub');
      fs.writeFileSync(input,buildDocx(name==='explicit'?'book':name));
      execFileSync(process.execPath, ['packages/cli/pandoc-plus.mjs','--profile=epub',
        '--preserve-font','--preserve-color','--preserve-font-size','--preserve-highlight',
        '--report='+path.join(dir,'report-'+name),input,'-o',output,
        ...(name==='explicit'?['--','-M','page-progression-direction=ltr']:[])]);
      verify(dir,name);
      if (name === 'width') verifySecondPass(dir);
      if (process.env.EPUBCHECK_JAR) {
        const log = execFileSync('java',['-jar',process.env.EPUBCHECK_JAR,output,'--usage'],{encoding:'utf8'});
        assert.match(log,/0 fatals \/ 0 errors \/ 0 warnings/);
      }
    }
    if (process.env.EAST_ASIAN_PLAYWRIGHT) {
      const {checkBrowser} = await import('./east-asian-browser.mjs');
      await checkBrowser(dir);
    }
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
