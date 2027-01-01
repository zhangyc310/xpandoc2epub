// Deterministic controlled binary/OOXML fixtures. Expected mathematics is
// authored here, independently of the production Haskell parser.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { zipDeflate } from './lib/zip-minimal.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const fixtureDir = path.join(root, 'tests/fixtures/legacy-math');
const cat = (...xs) => Buffer.concat(xs.map(x => Buffer.isBuffer(x) ? x : Buffer.from(x)));
const u16 = n => { const b=Buffer.alloc(2); b.writeUInt16LE(n & 65535); return b; };
const u32 = n => { const b=Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const sha = b => createHash('sha256').update(b).digest('hex');
export const ch = (v,c,face=3) => cat(v===3?[2,face+128]:[2,0,face+128],u16(typeof c==='number'?c:c.codePointAt(0)));
export const line = (v,...xs) => cat(v===3?[1]:[1,0],...xs,[0]);
export const tmpl = (v,s,variation,...xs) => cat(v===3?[3,s,variation,0]:[3,0,s,variation,0],...xs,[0]);
export const mtef = (v,...xs) => cat(v===3?[3,1,1,3,10]:[5,1,0,6,9,68,83,77,84,54,0,1],...xs,[0]);

export function compound(m) {
  const streamSize = Math.max(4096, Math.ceil((m.length+28)/512)*512);
  const sectors = streamSize/512;
  if (sectors>120) throw new Error('fixture too large for one FAT');
  const b=Buffer.alloc((sectors+3)*512); b.fill(0);
  Buffer.from('d0cf11e0a1b11ae1','hex').copy(b);
  b.writeUInt16LE(0x3e,24); b.writeUInt16LE(3,26); b.writeUInt16LE(0xfffe,28); b.writeUInt16LE(9,30); b.writeUInt16LE(6,32);
  b.writeUInt32LE(1,44); b.writeUInt32LE(0,48); b.writeUInt32LE(4096,56); b.writeUInt32LE(0xfffffffe,60); b.writeUInt32LE(0xfffffffe,68);
  b.fill(255,76,512); b.writeUInt32LE(1,76);
  function dir(pos,name,type,start,size) {
    const text=Buffer.from(name+'\0','utf16le'); text.copy(b,pos); b.writeUInt16LE(text.length,pos+64); b[pos+66]=type; b[pos+67]=1;
    b.fill(255,pos+68,pos+80); b.writeUInt32LE(start>>>0,pos+116); b.writeUInt32LE(size,pos+120);
  }
  dir(512,'Root Entry',5,0xfffffffe,0); b.writeUInt32LE(1,512+76);
  dir(640,'Equation Native',2,2,streamSize);
  b.fill(255,1024,1536); b.writeUInt32LE(0xfffffffe,1024); b.writeUInt32LE(0xfffffffd,1028);
  for(let i=0;i<sectors;i++) b.writeUInt32LE(i===sectors-1?0xfffffffe:i+3,1024+(i+2)*4);
  b.writeUInt16LE(28,1536); b.writeUInt32LE(0x20000,1538); b.writeUInt32LE(m.length,1544); m.copy(b,1564);
  return b;
}
const wrec = (type,...parts) => { let body=cat(...parts); if(body.length%2) body=cat(body,[0]); return cat(u32(3+body.length/2),u16(type),body); };
export function wmf(m=null, chunks=false) {
  const records=[wrec(0x103,u16(8)),wrec(0x20b,u16(0),u16(0)),wrec(0x20c,u16(80),u16(240))];
  function font(height,name,charset=0) {
    const b=Buffer.alloc(50); b.writeInt16LE(height,0); b.writeUInt16LE(400,8); b[13]=charset; b.write(name,18,'ascii'); records.push(wrec(0x2fb,b));
  }
  const text=(str,x,y)=>records.push(wrec(0x521,u16(str.length),Buffer.from(str,'latin1'),str.length%2?[0]:[],u16(y),u16(x)));
  font(-28,'Symbol',2);font(-28,'Times New Roman');font(-18,'Times New Roman');
  records.push(wrec(0x12e,u16(0)),wrec(0x102,u16(1)),wrec(0x201,u32(0xffffff)),wrec(0x209,u32(0)));
  records.push(wrec(0x12d,u16(0))); text('a',12,34);
  records.push(wrec(0x12d,u16(1))); text('+ x',40,34);
  records.push(wrec(0x12d,u16(2))); text('2',90,17);
  if (m) {
    const comment=x=>records.push(wrec(0x626,u16(15),u16(x.length),x));
    if(chunks) {
      for (const part of [m.subarray(0,9),m.subarray(9)]) comment(cat(Buffer.from('AppsMFCC'),u16(1),u32(m.length),u32(part.length),Buffer.from('Design Science, Inc./MTEF\0'),part));
    } else comment(cat(Buffer.from('MathTypeUU'),u16(m.length),m));
  }
  records.push(wrec(0));
  const data=cat(...records), header=cat(u16(1),u16(9),u16(0x300),u32((data.length+18)/2),u16(16),u32(Math.max(...records.map(x=>x.length/2))),u16(0));
  const place=Buffer.alloc(22);place.writeUInt32LE(0x9ac6cdd7);place.writeInt16LE(240,10);place.writeInt16LE(80,12);place.writeUInt16LE(96,14);
  let checksum=0;for(let i=0;i<20;i+=2) checksum^=place.readUInt16LE(i); place.writeUInt16LE(checksum,20);
  return cat(place,header,data);
}
const erec=(type,body)=>cat(u32(type),u32(8+body.length),body);
export function emf() {
  const header=Buffer.alloc(108);header.writeUInt32LE(1);header.writeUInt32LE(108,4);header.writeInt32LE(240,16);header.writeInt32LE(80,20);
  header.writeInt32LE(6350,32);header.writeInt32LE(2117,36);header.writeUInt32LE(0x464d4520,40);header.writeUInt32LE(0x10000,44);header.writeUInt16LE(8,56);
  header.writeInt32LE(1920,72);header.writeInt32LE(1080,76);header.writeInt32LE(508,80);header.writeInt32LE(286,84);
  const records=[header];
  function font(id,height) { const body=Buffer.alloc(324);body.writeUInt32LE(id);body.writeInt32LE(height,4);body.writeInt32LE(400,20);Buffer.from('Times New Roman\0','utf16le').copy(body,32);records.push(erec(82,body)); }
  function text(str,x,y) { const value=Buffer.from(str,'utf16le'), body=Buffer.alloc(68+Math.ceil(value.length/4)*4);body.writeUInt32LE(1,16);body.writeFloatLE(1,20);body.writeFloatLE(1,24);body.writeInt32LE(x,28);body.writeInt32LE(y,32);body.writeUInt32LE(str.length,36);body.writeUInt32LE(76,40);value.copy(body,68);records.push(erec(84,body)); }
  font(1,-28);font(2,-18);records.push(erec(18,u32(1)),erec(24,u32(0)),erec(22,u32(0)),erec(37,u32(1)));
  text('α + x',12,34);records.push(erec(37,u32(2)));text('2',91,17);records.push(erec(14,cat(u32(0),u32(0),u32(20))));
  header.writeUInt32LE(records.reduce((n,b)=>n+b.length,0),48);header.writeUInt32LE(records.length,52);
  return cat(...records);
}

const ns='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const relbase='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const rels=rows=>`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rows.join('')}</Relationships>`;
const rel=(id,type,target)=>`<Relationship Id="${id}" Type="${relbase+type}" Target="${target}"/>`;
const txt=s=>`<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`;
const para=s=>`<w:p>${s}</w:p>`;
export function docx(objects, extraBody='') {
  const files={}, relations=[rel('styles','styles','styles.xml'),rel('footnotes','footnotes','footnotes.xml')], footrels=[];
  const body=[],foot=[];
  objects.forEach((o,i)=>{
    const id=`eq${i}`, pid=`preview${i}`, original=`embeddings/${id}.bin`, preview=`media/${pid}.${o.previewKind||'wmf'}`;
    const links=o.footnote?footrels:relations;
    if(o.bin) {files[`word/${original}`]=o.bin;links.push(rel(id,'oleObject',original));}
    if(o.preview) {files[`word/${preview}`]=o.preview;links.push(rel(pid,'image',preview));}
    let run=o.image?`<w:r><w:pict><v:shape style="width:180pt;height:60pt"><v:imagedata r:id="${pid}"/></v:shape></w:pict></w:r>`:`<w:r><w:object><v:shape id="shape${i}" style="width:180pt;height:60pt">${o.preview?`<v:imagedata r:id="${pid}"/>`:''}</v:shape><o:OLEObject Type="Embed" ProgID="Equation.DSMT4" ShapeID="shape${i}" r:id="${id}"/></w:object></w:r>`;
    if(o.repeat) run+=run;
    if(o.inline)run=txt(`${o.label}: `)+run+txt(' end');
    const p=para(run);
    if(o.footnote){foot.push(`<w:footnote w:id="${i+1}">${p}</w:footnote>`);body.push(para(txt(o.label)+`<w:r><w:footnoteReference w:id="${i+1}"/></w:r>`));}
    else if(o.table)body.push(`<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${p}</w:tc></w:tr></w:tbl>`);
    else {if(!o.inline)body.push(para(txt(o.label)));body.push(p);}
  });
  files['[Content_Types].xml']='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/><Default Extension="wmf" ContentType="image/x-wmf"/><Default Extension="emf" ContentType="image/x-emf"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/></Types>';
  files['_rels/.rels']=rels([rel('main','officeDocument','word/document.xml')]);
  files['word/_rels/document.xml.rels']=rels(relations);files['word/_rels/footnotes.xml.rels']=rels(footrels);
  files['word/document.xml']=`<w:document ${ns}><w:body>${body.join('')}${extraBody}<w:sectPr/></w:body></w:document>`;
  files['word/footnotes.xml']=`<w:footnotes ${ns}>${foot.join('')}</w:footnotes>`;
  files['word/styles.xml']=`<w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`;
  return zipDeflate(files);
}

export function generate() {
  const out=path.join(fixtureDir,'generated');fs.mkdirSync(out,{recursive:true});const made=[];
  const save=(name,b,expect)=>{fs.writeFileSync(path.join(out,name),b);made.push({file:name,sha256:sha(b),bytes:b.length,expect});};
  const examples=[];
  for(const v of [3,5]) {
    const c=x=>ch(v,x),l=(...x)=>line(v,...x),t=(s,varn,...x)=>tmpl(v,s,varn,...x);
    const script=(base,sub,sup)=>cat(base,t(v===3?15:29,v===3?2:0,l(sub),l(sup)));
    const expressions=[
      ['fraction',t(v===3?14:11,0,l(c('a')),l(c('b'))),'mfrac'],
      ['scripts',script(c('x'),c('i'),c('2')),'msubsup'],
      ['number-script',cat(c('1'),c('2'),t(v===3?15:28,0,l(),l(c('2')))),'12²'],
      ['root',t(v===3?13:10,1,l(c('x')),l(c('3'))),'mroot'],
      ['sum',t(v===3?29:16,v===3?0:112,l(c('x')),l(c('i')),l(c('n'))),'∑'],
      ['integral',t(v===3?21:15,v===3?2:49,l(c('x')),l(c('0')),l(c('1'))),'∫'],
      ['matrix',cat(v===3?[5,0,2,0,2,2,0,0]:[5,0,0,2,0,2,2,0,0],l(c('a')),l(c('b')),l(c('c')),l(c('d')),[0]),'mtable'],
      ['fences',t(1,v===3?0:3,l(c('x'))),'(x)'],
      ['accent',t(v===3?17:13,0,l(c('x'))),'mover'],
      ['function',cat(ch(v,'s',2),ch(v,'i',2),ch(v,'n',2),t(1,v===3?0:3,l(c('x')))),'sin'],
      ['multiline',cat(v===3?[4,2,0]:[4,0,2,0],l(c('a'),c('='),c('b')),l(c('c'),c('='),c('d')),[0]),'mtable'],
    ];
    for(const [name,body,expect] of expressions) {const data=mtef(v,l(body));save(`v${v}-${name}.mtef`,data,expect);examples.push({label:`v${v}-${name}`,bin:compound(data),inline:name==='scripts',table:name==='matrix',footnote:name==='root'});}
  }
  const simple=mtef(5,line(5,ch(5,'α'),ch(5,'+'),ch(5,'x'),tmpl(5,28,0,line(5),line(5,ch(5,'2')))));
  const preview=wmf(),emfPreview=emf();save('preview.wmf',preview,'α + x²');save('preview.emf',emfPreview,'α + x²');
  examples.push({label:'WMF legacy comment',image:true,preview:wmf(simple)},{label:'WMF chunked comment',image:true,preview:wmf(simple,true)},{label:'same object repeated',bin:compound(simple),repeat:true,inline:true});
  save('structures.docx',docx(examples,para('<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>')), 'all supported structures + native OMML');
  const bads=[['unknown-version',Buffer.from([8,1,1,0,0])],['unknown-character',mtef(5,line(5,ch(5,0xe123)))],['truncated',simple.subarray(0,simple.length-5)],['empty',mtef(5,line(5))],['deep',mtef(5,cat(...Array.from({length:130},()=>[1,0]),ch(5,'x'),...Array.from({length:130},()=>[0])) )]];
  const fallback=bads.map(([label,m])=>({label,bin:compound(m),preview,inline:true}));
  fallback.push({label:'EMF fallback',bin:compound(bads[0][1]),preview:emfPreview,previewKind:'emf'});
  const cycle=compound(simple);cycle.writeUInt32LE(2,1032);fallback.push({label:'CFB cyclic chain',bin:cycle,preview});
  const length=compound(simple);length.writeUInt32LE(0xffffffff,1544);fallback.push({label:'native invalid length',bin:length,preview});
  fallback.push({label:'missing relationship',preview},{label:'both damaged',bin:Buffer.from([1,2,3]),preview:Buffer.from([0,0])},{label:'no preview',bin:compound(bads[0][1])});
  save('fallbacks.docx',docx(fallback),'9 displayed previews and 2 explicit failures');
  const extended=[];
  const c=x=>ch(5,x),l=(...xs)=>line(5,...xs),t=(s,v,...xs)=>tmpl(5,s,v,...xs);
  const add=(label,body)=>extended.push({label,bin:compound(mtef(5,l(body)))});
  add('prescript and postscript',cat(t(29,1,l(c('a')),l(c('b'))),c('x'),t(29,0,l(c('i')),l(c('2')))));
  add('prescript left-to-right order',cat(t(29,1,l(c('a')),l(c('b'))),t(29,1,l(c('c')),l(c('d'))),c('x')));
  add('prescript multi-digit base',cat(t(28,1,l(),l(c('n'))),c('1'),c('2')));
  add('empty script base',t(27,0,l(c('S'),t(27,0,l(c('0')),l())),l()));
  add('prescript at end has empty base',cat(c('a'),c('+'),t(27,1,l(c('b')),l())));
  add('backprime and horizontal strike',cat([2,1,131],u16(120),[6,0,7,0],c('+'),[2,1,131],u16(121),[6,0,16,0]));
  for(const type of [1,2])for(const length of [0,16,32]) {
    add(`${type===1?'double arrows':'harpoons'} length ${length}`,t(14,type|length|12,l(c('a')),l(c('b'))));
  }
  // Each edge differs: top solid, middle dashed, bottom dotted; left dotted,
  // internal solid, right dashed. Two-bit partitions are low pair first.
  add('matrix all edge styles',cat([5,0,0,2,0,2,2,57,39],l(c('a')),l(c('b')),l(c('c')),l(c('d')),[0]));
  extended.push({label:'v3 prescript',bin:compound(mtef(3,line(3,tmpl(3,44,2,line(3,ch(3,'i')),line(3,ch(3,'n'))),ch(3,'x'))))});
  add('v5 legacy space font',cat(ch(5,0xeb02,24),c('x')));
  save('extensions.docx',docx(extended),'15 exact structures: pre/post scripts, empty bases, pairs, embellishments, borders, legacy space');
  const invalid=[
    ['conflicting arrow kind',t(14,15,l(c('a')),l(c('b')))],
    ['conflicting arrow lengths',t(14,61,l(c('a')),l(c('b')))],
    ['nonempty inactive script slot',t(27,0,l(c('a')),l(c('b')))],
    ['nonempty inactive arrow label',t(14,4,l(c('a')),l(c('b')))],
    ['empty-only scripts',t(27,0,l(),l())],
  ].map(([label,body])=>({label,bin:compound(mtef(5,l(body)))}));
  save('extensions-invalid.docx',docx(invalid),'all invalid objects must retain explicit errors');
  const publicManifest=JSON.parse(fs.readFileSync(path.join(fixtureDir,'public/manifest.json')));
  const publicObjects=publicManifest.files.filter(x=>x.file.endsWith('.bin')).map(x=>({label:x.file,bin:fs.readFileSync(path.join(fixtureDir,'public',x.file))}));
  save('public-samples.docx',docx(publicObjects),'source-version sample corpus, see public results');
  fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({generator:'scripts/make-legacy-math-fixtures.mjs',license:'project license; constructed fixtures',files:made},null,2)+'\n');
  return made;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(JSON.stringify(generate().map(x=>x.file))+'\n');
