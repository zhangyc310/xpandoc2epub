// Exercise the project WASM, Lua normalization and EPUB3 writer together.
// These probes use unrelated text and IDs and do not need the source book.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {JSDOM} from 'jsdom';
import {zipDeflate} from '../scripts/lib/zip-minimal.mjs';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const mc = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const p = body => '<w:p>' + body + '</w:p>';
const r = (text, pr = '') => '<w:r>' + (pr ? '<w:rPr>'+pr+'</w:rPr>' : '') + '<w:t>'+text+'</w:t></w:r>';
const ea = (id, text, props) => r(text, '<w:eastAsianLayout w:id="'+id+'" '+props+'/>');
const vert = 'w:vert="on"';
const combine = 'w:combine="true" w:combineBrackets="curly"';
const ruby = (base, rt) => '<w:r><w:rPr><w:rFonts w:ascii="AsciiFace" w:eastAsia="CjkFace"/></w:rPr>' +
  '<w:ruby><w:rubyPr><w:rubyAlign w:val="center"/>' +
  '<w:hps w:val="9"/><w:hpsBaseText w:val="20"/><w:lid w:val="zh-CN"/></w:rubyPr>' +
  '<w:rt>'+rt+'</w:rt><w:rubyBase>'+base+'</w:rubyBase></w:ruby></w:r>';
const contents = text => '<w:txbxContent>'+p(r(text))+'</w:txbxContent>';
const fallback = '<w:pict><v:shape style="width:72pt;height:120pt" strokeweight=".5pt">' +
  '<v:textbox style="layout-flow:vertical-ideographic">'+contents('备选内容')+'</v:textbox></v:shape></w:pict>';
const choice = '<w:drawing><wp:inline><wp:extent cx="914400" cy="1524000"/>' +
  '<a:graphic><a:graphicData><wps:wsp><wps:cNvSpPr txBox="1"/><wps:txbx>'+contents('框中一列')+
  '</wps:txbx><wps:bodyPr vert="eaVert"/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing>';
function fixture(body) {
  return zipDeflate({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="r1" Type="'+rel+'/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': '<w:document xmlns:w="'+w+'" xmlns:mc="'+mc+'" xmlns:v="urn:schemas-microsoft-com:vml" '+
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '+
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '+
      'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><w:body>'+body+'</w:body></w:document>',
  });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-ea-'));
function convert(name, body) {
  const input = path.join(dir, name+'.docx');
  const epub = path.join(dir, name+'.epub');
  const report = path.join(dir, name);
  fs.writeFileSync(input, fixture(body));
  execFileSync(process.execPath, ['packages/cli/pandoc-plus.mjs', '--profile=epub', '--preserve-font',
    '--report='+report, input, '-o', epub], {stdio:'inherit'});
  if (process.env.EPUBCHECK_JAR) {
    execFileSync('java', ['-jar', process.env.EPUBCHECK_JAR, epub, '--usage'], {stdio:'inherit'});
  }
  const read = entry => execFileSync('unzip',['-p',epub,entry],{encoding:'utf8'});
  const chapter = read('EPUB/text/ch001.xhtml');
  assert.doesNotMatch(chapter, /data-docx-|<script/);
  const doc = new JSDOM(chapter, {contentType:'application/xhtml+xml'}).window.document;
  const source = JSON.parse(fs.readFileSync(path.join(report,'source.json')));
  return {doc, source, css:read('EPUB/styles/*.css')};
}

try {
  const {doc, source, css} = convert('mixed',
    p(ruby(r('重庆'), r('ch')+r('óng qìng')+r('hidden','<w:vanish/>'))) +
    p(ruby(r('保留'), '')+ruby(r('&lt;'), r('&amp;'))) +
    p(ea(81,'XY',vert)+ea(82,'7890',vert+' w:vertCompress="1"')+ea(83,'off','w:vert="0"')) +
    p(ea(91,'WXYZ',combine)+ea(91,'汉字',combine)+ea(92,'山川海洋',combine)) +
    p(ea(93,'a\u0301bc','w:combine="1"')+r('隔')+ea(93,'甲乙','w:combine="1"')) +
    p('<w:r><mc:AlternateContent><mc:Choice Requires="wps">'+choice+'</mc:Choice><mc:Fallback>'+fallback+'</mc:Fallback></mc:AlternateContent></w:r>') +
    p('<w:pPr><w:sectPr/></w:pPr>'+r('横向止')) + p(r('竖向')+ea(101,'87',vert)) +
    '<w:sectPr><w:textDirection w:val="tbRl"/></w:sectPr>');
  const attr = JSON.stringify(source.blocks);
  assert.match(attr,/docx-ruby/);
  assert.match(attr,/data-docx-ea-vertCompress/);
  assert.match(attr,/data-docx-ea-combineBrackets/);
  assert.equal(source.meta['docx-style-source'].c.sections.c[1].c.textDirection.c, 'tbRl');
  assert.equal(doc.querySelectorAll('ruby').length,2);
  assert.equal(doc.querySelector('ruby').firstChild.textContent,'重庆');
  const rubyStyle = [...doc.querySelector('ruby').parentElement.classList].find(x => x.startsWith('docx-s-'));
  assert.ok(rubyStyle);
  assert.match(css, new RegExp('\\.'+rubyStyle+'\\{[^}]*font-family:"CjkFace"'));
  assert.equal(doc.querySelector('rt').textContent,'chóng qìng');
  assert.match(doc.querySelector('rt').getAttribute('style'),/0\.4500em/);
  assert.match(doc.body.textContent,/保留<&/);
  assert.doesNotMatch(doc.body.textContent,/hidden|备选内容/);
  assert.equal(doc.querySelectorAll('.docx-ea-vert').length,3);
  assert.equal(doc.querySelector('.docx-ea-fit').textContent,'7890');
  assert.deepEqual([...doc.querySelectorAll('.docx-ea-combine')].map(x=>x.textContent),
    ['{WXYZ汉字}','{山川海洋}','a\u0301bc','甲乙']);
  assert.deepEqual([...doc.querySelectorAll('.docx-ea-row')].map(x=>x.textContent),
    ['WXYZ','汉字','山川','海洋','a\u0301b','c','甲','乙']);
  assert.equal(doc.querySelectorAll('.docx-textbox').length,1);
  assert.equal(doc.querySelector('.docx-textbox').textContent,'框中一列');
  assert.match(doc.querySelector('.docx-textbox').getAttribute('style'), /writing-mode:vertical-rl/);
  assert.equal(doc.querySelectorAll('.docx-textbox.docx-vertical').length,1);
  assert.equal(doc.querySelector('.docx-section.docx-vertical').textContent.trim(),'竖向87');
  assert.match(css,/text-combine-upright:\s*all/);
  assert.match(css,/\.docx-ea-row/);
  const vml = convert('vml',p('<w:r>'+fallback+'</w:r>')+p(ea(1,'普通','w:combine="false"')));
  assert.equal(vml.doc.querySelector('.docx-textbox').textContent,'备选内容');
  assert.match(vml.doc.querySelector('.docx-textbox').getAttribute('style'), /writing-mode:vertical-rl/);
  assert.equal(vml.doc.querySelectorAll('.docx-textbox.docx-vertical').length,1);
  assert.equal(vml.doc.querySelector('.docx-ea-combine'), null);
  assert.doesNotMatch(vml.css,/\.docx-ea-row/);
  console.log('PASS: ruby, mixed orientation, adjacent groups, section, DrawingML and VML fallback');
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
