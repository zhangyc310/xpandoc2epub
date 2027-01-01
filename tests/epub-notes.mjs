// End-to-end WASM regression. No private probe file or native pandoc required.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {JSDOM} from 'jsdom';
import {zipDeflate} from '../scripts/lib/zip-minimal.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-notes-'));
const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationships = entries => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  entries.map(([id, target]) => `<Relationship Id="${id}" Type="${rel}/${id}" Target="${target}"/>`).join('') + '</Relationships>';
const ref = (kind, id) => `<w:r><w:${kind}Reference w:id="${id}"/></w:r>`;
const section = (fmt, restart, start) => `<w:sectPr><w:footnotePr><w:numFmt w:val="${fmt}"/><w:numRestart w:val="${restart}"/><w:numStart w:val="${start}"/></w:footnotePr></w:sectPr>`;
const p = t => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const note = (kind,id,text) => `<w:${kind} w:id="${id}"><w:p><w:r><w:${kind}Ref/></w:r><w:r><w:t>${text}</w:t></w:r></w:p>${id===7?p('第二段'):''}</w:${kind}>`;
function fixture(pos) {
  const parts = ['footnotes','endnotes','settings'];
  return zipDeflate({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      ['document',...parts].map(k=>`<Override PartName="/word/${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${k==='document'?'document.main':k}+xml"/>`).join('')+'</Types>',
    '_rels/.rels': relationships([['officeDocument','word/document.xml']]),
    'word/_rels/document.xml.rels': relationships(parts.map(k=>[k,k+'.xml'])),
    'word/settings.xml': `<w:settings xmlns:w="${w}"><w:endnotePr><w:pos w:val="${pos}"/></w:endnotePr></w:settings>`,
    'word/document.xml': `<w:document xmlns:w="${w}"><w:body>
      <w:p><w:r><w:t>甲</w:t></w:r>${ref('footnote',7)}<w:r><w:br w:type="page"/></w:r></w:p>
      <w:p><w:pPr>${section('decimalEnclosedCircleChinese','eachPage',1)}</w:pPr><w:r><w:t>乙</w:t></w:r>${ref('footnote',4)}${ref('endnote',7)}</w:p>
      <w:p><w:r><w:t>丙</w:t></w:r>${ref('footnote',5)}${ref('endnote',6)}</w:p>
      ${section('decimal','eachSect',3)}</w:body></w:document>`,
    'word/footnotes.xml': `<w:footnotes xmlns:w="${w}">${note('footnote',4,'后注')}${note('footnote',5,'再注')}${note('footnote',7,'&lt;script&gt;纯文本&lt;/script&gt;')}</w:footnotes>`,
    'word/endnotes.xml': `<w:endnotes xmlns:w="${w}">${note('endnote',6,'尾二')}${note('endnote',7,'尾一')}</w:endnotes>`,
  });
}
try {
  for (const pos of ['sectEnd','docEnd']) {
    const script = pos === 'sectEnd';
    const file = path.join(dir,pos+'.docx');
    const epub = file+'.epub';
    fs.writeFileSync(file,fixture(pos));
    execFileSync(process.execPath,['packages/cli/pandoc-plus.mjs',file,'-o',epub,'--report='+file+'.report',
      ...(script?['--note-preview']:[])],{stdio:'inherit'});
    const read = entry => execFileSync('unzip',['-p',epub,'EPUB/'+entry],{encoding:'utf8'});
    const ast = JSON.parse(fs.readFileSync(file+'.report/source.json'));
    assert.match(JSON.stringify(ast.blocks),/docx-source-note/);
    assert.equal(ast.meta['docx-style-source'].c.settings.c.endnotePr.c.pos.c,pos);
    const dom = new JSDOM(read('text/ch001.xhtml'),{contentType:'application/xhtml+xml',url:'https://example.invalid/text/ch001.xhtml'});
    const doc = dom.window.document;
    const refs = [...doc.querySelectorAll('a.xp-note-ref')];
    assert.deepEqual(refs.map(a=>a.textContent),['①','②','i','3','ii']);
    assert.equal(doc.querySelectorAll('script').length,Number(script));
    assert.equal(read('content.opf').includes('scripted'),script);
    assert.equal(doc.querySelectorAll('.xp-note').length,5);
    assert.equal(doc.querySelectorAll('.xp-endnote').length,2);
    assert.equal(doc.querySelectorAll('.xp-notes').length,script?4:3);
    const notes = refs.map(a=>doc.getElementById(a.hash.slice(1)));
    for (const [i,n] of notes.entries()) {
      assert.equal(n.querySelector('.xp-note-label').textContent,refs[i].textContent);
      assert.equal(n.querySelector('a.xp-note-back').hash,'#'+refs[i].id);
    }
    assert.equal(notes[0].querySelectorAll('p').length,2);
    assert.match(notes[0].textContent,/<script>纯文本<\/script>/);
    assert.equal(Boolean(notes[2].compareDocumentPosition(refs[3]) & 4),script);
    dom.window.close();
    if (process.env.EPUBCHECK_JAR) execFileSync('java',['-jar',process.env.EPUBCHECK_JAR,epub,'--usage'],{stdio:'inherit'});
    console.log('PASS',pos);
  }
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
