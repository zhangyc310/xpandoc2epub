import fs from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { generate, fixtureDir } from '../scripts/make-legacy-math-fixtures.mjs';
import { sha256File, readZipInventory } from '../packages/conversion-contract/index.mjs';
import { inlinePreviewImages } from '../web-demo/preview.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out=path.join(root,'tests/results/legacy-math');fs.mkdirSync(out,{recursive:true});
generate();
const checks=[];
function check(name,fn) { fn(); checks.push(name); process.stdout.write(`PASS ${name}\n`); }
function read(name) { return fs.readFileSync(name,'utf8'); }
function walk(x,fn) { if(!x||typeof x!=='object')return; fn(x);Object.values(x).forEach(v=>Array.isArray(v)?v.forEach(n=>walk(n,fn)):walk(v,fn)); }
function formulas(ast){const r=[];walk(ast,n=>{if(n.t==='Span'&&n.c[0][1].includes('legacy-math'))r.push(n);});return r;}
function attrs(n){return Object.fromEntries(n.c[0][2]);}
function math(n){const r=[];walk(n,x=>{if(x.t==='RawInline'&&x.c[0]==='html')r.push(x.c[1]);});return r.join('');}
function mathXML(source){return new JSDOM(source,{contentType:'application/xml'}).window.document;}
function presentationText(source){const doc=mathXML(source);return (doc.querySelector('semantics')?.firstElementChild||doc.documentElement).textContent;}
function tex(source){const doc=mathXML(source),semantics=doc.documentElement.firstElementChild;assert.equal(semantics.localName,'semantics');assert.equal(semantics.children.length,2);const annotation=semantics.lastElementChild;assert.equal(annotation.localName,'annotation');assert.equal(doc.querySelectorAll('annotation').length,1);assert.equal(annotation.getAttribute('encoding'),'application/x-tex');assert.equal(annotation.children.length,0);assert(annotation.textContent.trim());return annotation.textContent;}
function htmlTex(html){return Array.from(html.matchAll(/<math\b[\s\S]*?<\/math>/g),m=>tex(m[0]));}
function convert(name,format,enhanced=false,strict=false) {
  const source=path.join(fixtureDir,'generated',`${name}.docx`), before=sha256File(source);
  const dir=path.join(out,`${name}-${format}-${enhanced?'styled':'plain'}${strict?'-strict':''}`);fs.mkdirSync(dir,{recursive:true});
  const output=path.join(dir,`output.${format}`), report=path.join(dir,'report');
  const args=[path.join(root,'packages/cli/pandoc-plus.mjs'),source,'-o',output,`--report=${report}`];
  if(enhanced)args.push('--preserve-font','--preserve-color','--preserve-font-size');
  if(strict)args.push('--strict');
  const run=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:240000,maxBuffer:16*1024*1024});
  fs.writeFileSync(path.join(dir,'stderr.log'),run.stderr||'');
  assert.equal(sha256File(source),before,'source DOCX unchanged');
  assert.equal(run.status,strict?5:0,run.stderr||run.error?.message);
  const ast=JSON.parse(read(path.join(report,'normalized.json'))), diagnostics=JSON.parse(read(path.join(report,'diagnostics.json')));
  return {dir,output,report,ast,diagnostics,run};
}

try {
  const structure=convert('structures','html');
  const nodes=formulas(structure.ast);
  check('26 distinct formula references, all converted',()=>{assert.equal(nodes.length,26);assert(nodes.every(n=>attrs(n)['data-math-status']==='converted'));assert.equal(new Set(nodes.map(n=>attrs(n)['data-math-id'])).size,26);});
  const bySource=s=>nodes.find(n=>attrs(n)['data-math-source']===s);
  for(const offset of [0,11]) {
    const formula=i=>math(bySource(`word/embeddings/eq${i+offset}.bin`));
    check(`v${offset?5:3} fraction/script/root/operator/matrix/fence/accent/function/pile content`,()=>{
      assert.match(formula(0),/<mfrac><mi>a<\/mi><mi>b<\/mi><\/mfrac>/);
      assert.match(formula(1),/<msubsup><mi>x<\/mi><mi>i<\/mi><mn>2<\/mn><\/msubsup>/);
      assert.match(formula(2),/<msup><mn>12<\/mn><mn>2<\/mn><\/msup>/);
      assert.match(formula(3),/<mroot><mi>x<\/mi><mn>3<\/mn><\/mroot>/);
      assert.match(formula(4),/<munderover><mo>∑<\/mo><mi>i<\/mi><mi>n<\/mi>/);
      assert.match(formula(5),/<msubsup><mo>∫<\/mo><mn>0<\/mn><mn>1<\/mn>/);
      const matrix=new JSDOM(formula(6),{contentType:'application/xml'}).window.document;
      assert.equal(matrix.querySelectorAll('mtr').length,2);assert.equal(matrix.querySelectorAll('mtd').length,4);assert.equal(presentationText(formula(6)),'abcd');
      assert.match(formula(7),/>\(<\/mo><mi>x<\/mi><mo[^>]*>\)<\/mo>/);
      assert.match(formula(8),/<mover><mi>x<\/mi><mo[^>]*>¯<\/mo>/);
      assert.match(formula(9),/>sin<\/mi>/);assert.match(formula(10),/<mtable>/);
    });
  }
  check('inline, standalone, table and footnotes survive',()=>{assert(bySource('word/embeddings/eq1.bin').c[0][1].includes('inline'));assert(bySource('word/embeddings/eq0.bin').c[0][1].includes('display'));let tables=0,notes=0;walk(structure.ast,n=>{if(n.t==='Table'&&formulas(n).length)tables++;if(n.t==='Note'&&formulas(n).length)notes++;});assert.equal(tables,2);assert.equal(notes,2);});
  check('both structured WMF comment formats produce matching MathML',()=>{const wmfs=nodes.filter(n=>attrs(n)['data-math-container']==='wmf');assert.equal(wmfs.length,2);assert.equal(math(wmfs[0]),math(wmfs[1]));assert.match(math(wmfs[0]),/<msup><mi>x<\/mi><mn>2<\/mn>/);});
  check('native OMML remains Math; all 26 legacy formulas also carry TeX annotations',()=>{let count=0;walk(structure.ast,n=>{if(n.t==='Math')count++;});assert.equal(count,1);const dom=new JSDOM(read(structure.output));assert.equal(dom.window.document.querySelectorAll('math').length,27);assert.equal(dom.window.document.querySelectorAll('.legacy-math annotation').length,26);assert.equal(htmlTex(read(structure.output)).length,27);});
  check('v3/v5 OLE and both WMF containers have usable TeX with one annotation each',()=>{
    nodes.forEach(n=>tex(math(n)));
    for(const offset of [0,11]){const t=i=>tex(math(bySource(`word/embeddings/eq${i+offset}.bin`)));assert.equal(t(0),String.raw`\frac{a}{b}`);assert.equal(t(1),String.raw`x_{i}^{2}`);assert.equal(t(3),String.raw`\sqrt[3]{x}`);assert.match(t(6),/a & b/);}
    for(const n of nodes.filter(n=>attrs(n)['data-math-container']==='wmf'))assert.equal(tex(math(n)),String.raw`\alpha + x^{2}`);
  });
  check('original binaries are retained in reports, absent from display assets',()=>{assert(fs.existsSync(path.join(structure.report,'assets/word/embeddings/eq0.bin')));assert(!fs.existsSync(path.join(structure.dir,'assets/word/embeddings')));});
  const styled=convert('structures','json',true);
  check('style pipeline preserves exact authoritative MathML',()=>{assert.deepEqual(formulas(styled.ast).map(math),nodes.map(math));assert.deepEqual(formulas(JSON.parse(read(styled.output))).map(math),nodes.map(math));});
  const epub=convert('structures','epub',true);
  check('structural EPUB has no binary metafile or OLE resources',()=>{const inv=readZipInventory(epub.output);assert(inv.ok);assert(!inv.entries.some(e=>/\.(wmf|emf|bin)$/i.test(e.name)));});
  const fallback=convert('fallbacks','html');
  check('nine previews, two explicit failures with positioned parse errors',()=>{const fsn=formulas(fallback.ast);assert.equal(fsn.length,11);assert.equal(fsn.filter(n=>attrs(n)['data-math-status']==='preview').length,9);assert.equal(fsn.filter(n=>attrs(n)['data-math-status']==='failed').length,2);assert(fsn.every(n=>attrs(n)['data-math-error']));assert(fsn.some(n=>attrs(n)['data-math-error']==='MATH_BUDGET'));});
  check('WMF and EMF previews preserve alpha, x and elevated 2',()=>{
    const files=fs.readdirSync(path.join(fallback.dir,'assets/legacy-math'));assert.equal(files.length,2);
    for(const name of files){const dom=new JSDOM(read(path.join(fallback.dir,'assets/legacy-math',name)),{contentType:'image/svg+xml'});const doc=dom.window.document;assert.equal(doc.documentElement.namespaceURI,'http://www.w3.org/2000/svg');const texts=[...doc.getElementsByTagNameNS('*','text')];assert(texts.some(t=>t.textContent.includes('α')));assert(texts.some(t=>t.textContent.includes('x')));const sup=texts.find(t=>t.textContent==='2'),base=texts.find(t=>t.textContent.includes('x'));assert(Number(sup.getAttribute('y'))<Number(base.getAttribute('y')));assert(Number(sup.getAttribute('font-size'))<Number(base.getAttribute('font-size')));assert(!doc.querySelector('script,foreignObject'));}
  });
  check('demo embeds all preview images before temporary cleanup',()=>{const html=inlinePreviewImages(read(fallback.output),fallback.dir);const imgs=[...new JSDOM(html).window.document.images];assert.equal(imgs.length,9);assert(imgs.every(i=>i.getAttribute('src').startsWith('data:image/svg+xml;base64,')));fs.writeFileSync(path.join(out,'fallbacks-preview.html'),html);});
  const fallbackEpub=convert('fallbacks','epub',true);
  check('EPUB fallback packages SVG and never WMF/EMF/OLE',()=>{const inv=readZipInventory(fallbackEpub.output);assert.equal(inv.entries.filter(e=>/\.svg$/.test(e.name)).length,2);assert(!inv.entries.some(e=>/\.(wmf|emf|bin)$/i.test(e.name)));});
  const strict=convert('fallbacks','html',false,true);
  check('strict refuses output but retains diagnostics and original attachments',()=>{assert(!fs.existsSync(strict.output));assert.equal(strict.diagnostics.ok,false);assert(fs.existsSync(path.join(strict.report,'assets/word/embeddings/eq0.bin')));});
  const publicSamples=convert('public-samples','html');
  const corpus=JSON.parse(read(path.join(fixtureDir,'public/manifest.json'))).files.filter(f=>f.file.endsWith('.bin'));

  const publicResults=[];
  check('all 37 public samples convert and preserve source XML characters',()=>{
    const pf=formulas(publicSamples.ast);assert.equal(pf.length,37);
    corpus.forEach((file,i)=>{
      assert.equal(sha256File(path.join(fixtureDir,'public',file.file)),file.sha256);
      const n=pf.find(x=>attrs(x)['data-math-source']===`word/embeddings/eq${i}.bin`);assert(n,file.file);
      const a=attrs(n);assert.equal(Number(a['data-mtef-version']),file.mtefVersion,file.file);
      {
        assert.equal(a['data-math-status'],'converted',file.file);
        const expectedPath=path.join(fixtureDir,'public/expected',file.file.replace(/\.bin$/,'.xml'));
        const xml=new JSDOM(read(expectedPath),{contentType:'application/xml'}).window.document;
        const text=presentationText(math(n));
        const counts={};for(const c of xml.querySelectorAll('char')) {
          if(c.parentElement.localName==='tmpl')continue;
          const code=Number(c.querySelector('mt_code_value')?.textContent);if(!code||code>=0xe000)continue;
          const char=String.fromCodePoint(code);if(/\s/.test(char))continue;counts[char]=(counts[char]||0)+1;
        }
        for(const [char,count] of Object.entries(counts))assert([...text].filter(c=>c===char).length>=count,`${file.file}: lost ${char}`);
      }
      publicResults.push({file:file.file,version:file.mtefVersion,status:a['data-math-status'],reason:a['data-math-error']||null});
    });
  });
  const publicNodes=formulas(publicSamples.ast);
  const publicMath=file=>{const i=corpus.findIndex(x=>x.file===file);return math(publicNodes.find(n=>attrs(n)['data-math-source']===`word/embeddings/eq${i}.bin`));};
  const xml=s=>new JSDOM(s,{contentType:'application/xml'}).window.document;
  check('public prescripts attach to following bases with exact sub/sup order',()=>{
    const ms=[...xml(publicMath('mathtype5/equation13.bin')).querySelectorAll('mmultiscripts')];
    assert.deepEqual(ms.map(n=>[...n.children].map(x=>x.localName==='none'?null:x.localName==='mprescripts'?'PRE':x.textContent)),[['c','PRE','b','a'],['f','PRE','e','d'],['m','PRE','l',null],['o','PRE',null,'n']]);
  });
  check('old space font produces spaces in v3 and v5 without invented arrows',()=>{
    for(const file of ['mathtype3/frac.bin','mathtype3/matrix_2x1.bin','mathtype5/mathtype5_frac_sub.bin']) {
      const doc=xml(publicMath(file));assert(doc.querySelector('mspace'),file);assert(!/[⥄⥂⤢⤡]/u.test(presentationText(publicMath(file))),file);
    }
    const doc=xml(publicMath('mathtype5/mathtype5_frac_sub.bin')),den=doc.querySelector('msqrt mfrac').children[1];assert.equal(den.localName,'msub');assert.equal(den.children[0].localName,'mrow');assert.equal(den.children[0].children.length,0);assert.equal(den.children[1].localName,'msub');assert.deepEqual([...den.children[1].children].map(n=>n.textContent),['S','0']);
  });
  check('every public matrix partition agrees with independent source XML',()=>{
    for(const file of ['mathtype5/matrix-border.bin','mathtype5/matrix-border2.bin']) {
      const source=xml(read(path.join(fixtureDir,'public/expected',file.replace(/\.bin$/,'.xml')))).querySelector('matrix');
      const hs=[...source.querySelectorAll(':scope > row_parts')].map(n=>Number(n.textContent)),vs=[...source.querySelectorAll(':scope > col_parts')].map(n=>Number(n.textContent));
      const matrix=xml(publicMath(file)).querySelector('mtable'),rows=[...matrix.children];assert.equal(rows.length,hs.length-1);
      const styles=['none','solid','dashed','dotted'];
      rows.forEach((r,i)=>{assert.equal(r.children.length,vs.length-1);[...r.children].forEach((cell,j)=>{
        const style=cell.getAttribute('style');const has=(side,n)=>n?assert(style.includes(`border-${side}:0.06em ${styles[n]} currentColor;`),`${file} ${i},${j} ${side}`):assert(!style.includes(`border-${side}:`),`${file} ${i},${j} unexpected ${side}`);
        has('top',hs[i]);has('left',vs[j]);has('bottom',i===rows.length-1?hs.at(-1):0);has('right',j===r.children.length-1?vs.at(-1):0);
      });});
    }
  });
  check('all 27 public arrow templates retain their individual kinds and label slots',()=>{
    const src=xml(read(path.join(fixtureDir,'public/expected/mathtype5/arrows.xml')));
    const templates=[...src.querySelectorAll('tmpl')].filter(n=>n.querySelector(':scope > selector')?.textContent==='tmARROW');
    const arrows=[...xml(publicMath('mathtype5/arrows.bin')).querySelectorAll('mover,munder,munderover')].filter(n=>!n.hasAttribute('accent')&&((n.children[0].localName==='mo'&&/^[←→↔]$/u.test(n.children[0].textContent))||n.children[0].getAttribute('accent')==='true'));
    assert.equal(templates.length,27);assert.equal(arrows.length,27);
    templates.forEach((src,i)=>{
      const variation=[...src.querySelectorAll(':scope > variation')].map(x=>x.textContent),has=s=>variation.includes(s),node=arrows[i],base=node.children[0];
      const labels=[...src.querySelectorAll(':scope > slot')].map(n=>[...n.querySelectorAll('char > mt_code_value')].map(x=>String.fromCodePoint(Number(x.textContent))).join(''));
      assert.equal(node.localName,labels[0]&&labels[1]?'munderover':labels[0]?'mover':'munder');
      const got=node.localName==='munderover'?[node.children[2].textContent,node.children[1].textContent]:node.localName==='mover'?[node.children[1].textContent,'']:['',node.children[1].textContent];assert.deepEqual(got,labels,`arrow ${i} labels`);
      if(has('tvAR_DOUBLE')||has('tvAR_HARPOON')) {
        assert.equal(base.localName,'mover');assert.deepEqual([...base.children].map(x=>x.textContent),has('tvAR_HARPOON')?['↽','⇀']:['←','→']);
        assert(base.children[0].getAttribute('style').includes(`scaleX(${has('tvAR_LOS')?'1.1':'2'})`));assert(base.children[1].getAttribute('style').includes(`scaleX(${has('tvAR_SOL')?'1.1':'2'})`));
      } else assert.equal(base.textContent,has('tvAR_LEFT')?(has('tvAR_RIGHT')?'↔':'←'):'→');
    });
  });
  const extensions=convert('extensions','html'), ext=formulas(extensions.ast).map(math);
  check('15 controlled extension formulas all convert',()=>{assert.equal(ext.length,15);assert(formulas(extensions.ast).every(n=>attrs(n)['data-math-status']==='converted'));});
  check('script combinations, order, number bases and absent slots retain exact structure',()=>{
    const children=i=>[...xml(ext[i]).querySelector('mmultiscripts').children].map(n=>n.localName==='none'?null:n.localName==='mprescripts'?'PRE':n.textContent);
    assert.deepEqual(children(0),['x','i','2','PRE','a','b']);assert.deepEqual(children(1),['x','PRE','a','b','c','d']);assert.deepEqual(children(2),['12','PRE',null,'n']);assert.deepEqual(children(4),['','PRE','b',null]);assert.deepEqual(children(13),['x','PRE','i','n']);
  });
  check('arrow kinds, directions and unequal lengths are preserved',()=>{
    for(let i=6;i<12;i++) {
      const doc=xml(ext[i]),pair=doc.querySelector('mover[accent="true"]');assert(pair);const [bottom,top]=pair.children;
      assert.equal(top.textContent,i<9?'→':'⇀');assert.equal(bottom.textContent,i<9?'←':'↽');
      const order=(i-6)%3;assert(top.getAttribute('style').includes(`scaleX(${order===2?'1.1':'2'})`));assert(bottom.getAttribute('style').includes(`scaleX(${order===1?'1.1':'2'})`));
      const labels=doc.querySelector('munderover');assert.equal(labels.children[1].textContent,'b');assert.equal(labels.children[2].textContent,'a');
    }
    assert.equal(xml(publicMath('mathtype5/arrows.bin')).querySelectorAll('mover[accent="true"]').length,18);
    assert.equal(xml(publicMath('mathtype5/embellishments.bin')).querySelector('mmultiscripts').textContent,'d‵');assert(xml(ext[5]).querySelector('menclose[notation="horizontalstrike"]'));
  });
  const invalid=convert('extensions-invalid','html');
  check('invalid variants and empty-only scripts fail as whole formulas',()=>{const ns=formulas(invalid.ast);assert.equal(ns.length,5);assert(ns.every(n=>attrs(n)['data-math-status']==='failed'));assert.deepEqual(ns.map(n=>attrs(n)['data-math-error']),['MATH_TEMPLATE_INVALID','MATH_TEMPLATE_INVALID','MATH_TEMPLATE_INVALID','MATH_TEMPLATE_INVALID','MATH_EMPTY']);});
  const extStyled=convert('extensions','json',true);
  check('style pass preserves every extension MathML byte',()=>assert.deepEqual(formulas(extStyled.ast).map(math),ext));
  const extEpub=convert('extensions','epub',true),publicEpub=convert('public-samples','epub',true);
  check('all 78 successful legacy formulas have nonempty, text-only LaTeX annotations',()=>{assert.equal([...nodes,...publicNodes,...formulas(extensions.ast)].map(n=>tex(math(n))).length,78);});
  check('extended TeX preserves prescript order, paired arrows, strike and matrix partitions',()=>{
    assert.match(tex(ext[0]),/\{\}_\{a\}\^\{b\}x_\{i\}\^\{2\}/);
    assert.match(tex(ext[1]),/\{\}_\{a\}\^\{b\}\{\}_\{c\}\^\{d\}x/);
    assert.match(tex(ext[5]),/\\sout\{\\ensuremath\{/);
    for(let i=6;i<12;i++){const t=tex(ext[i]);assert.match(t,/\\substack/);assert.match(t,i<9?/\\rightarrow/:/\\rightharpoonup/);assert.match(t,i<9?/\\leftarrow/:/\\leftharpoondown/);assert.equal((t.match(/\\scalebox\{1\.1\}/g)||[]).length,(i-6)%3===0?0:1);}
    const matrixTeX=tex(publicMath('mathtype5/matrix-border.bin'))+tex(publicMath('mathtype5/matrix-border2.bin'));assert.match(matrixTeX,/\\hline/);assert.match(matrixTeX,/\\hdashline\[3pt\/2pt\]/);assert.match(matrixTeX,/;\{0\.6pt\/2pt\}/);
  });
  check('HTML and actual EPUB preserve identical LaTeX, with no annotations on fallbacks',()=>{
    for(const [htmlResult,epubResult] of [[structure,epub],[extensions,extEpub],[publicSamples,publicEpub],[fallback,fallbackEpub]]){
      const inv=readZipInventory(epubResult.output),files=inv.entries.filter(e=>e.name.endsWith('.xhtml')).map(e=>e.name);
      const r=spawnSync('unzip',['-p',epubResult.output,...files],{encoding:'utf8',maxBuffer:16*1024*1024});assert.equal(r.status,0,r.stderr);
      assert.deepEqual(htmlTex(r.stdout),htmlTex(read(htmlResult.output)));
    }
    assert.equal(htmlTex(read(fallback.output)).length,0);assert.equal(htmlTex(read(invalid.output)).length,0);
    const matrix=math(bySource('word/embeddings/eq6.bin'));assert.match(matrix,/a &amp; b/);assert.match(tex(matrix),/a & b/);
  });
  fs.writeFileSync(path.join(out,'tex-annotations.json'),JSON.stringify({structures:nodes.map(n=>tex(math(n))),extensions:ext.map(tex),publicSamples:publicNodes.map(n=>tex(math(n)))},null,2)+'\n');
  fs.writeFileSync(path.join(out,'public-samples.json'),JSON.stringify(publicResults,null,2)+'\n');
  const jar=process.env.EPUBCHECK_JAR||path.join(homedir(),'.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar');
  assert(fs.existsSync(jar),'EPUBCheck 5.3.0 required; set EPUBCHECK_JAR');
  for(const result of [epub,fallbackEpub,extEpub,publicEpub]) check(`EPUBCheck ${path.basename(result.dir)}`,()=>{const r=spawnSync('java',['-jar',jar,result.output],{encoding:'utf8',timeout:60000});fs.writeFileSync(path.join(result.dir,'epubcheck.txt'),(r.stdout||'')+(r.stderr||''));assert.equal(r.status,0,(r.stdout||'')+(r.stderr||''));});
  fs.writeFileSync(path.join(out,'test-report.json'),JSON.stringify({ok:true,engine:JSON.parse(read(path.join(root,'dist/manifest.json'))).sha256,checks,public:publicResults},null,2)+'\n');
} catch(err) {fs.writeFileSync(path.join(out,'test-report.json'),JSON.stringify({ok:false,checks,error:err.stack},null,2)+'\n');throw err;}
