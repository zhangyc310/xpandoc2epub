const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[2]),expected=require(root+'/expected.json');
async function read(page,cdp){
  await page.evaluate(async()=>{document.body.offsetHeight;await document.fonts.ready});
  const rows=await page.locator('p').evaluateAll(ps=>ps.map(p=>{
    let el=p;while(el.firstElementChild)el=el.firstElementChild;
    const css=getComputedStyle(el),range=document.createRange();
    range.selectNodeContents(p);
    const b=range.getBoundingClientRect();
    return {text:p.textContent,css:css.fontFamily,style:css.fontStyle,weight:css.fontWeight,
      size:css.fontSize,box:[b.left,b.top,b.right,b.bottom],
      visible:el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
  }));
  const {root:{nodeId}}=await cdp.send('DOM.getDocument');
  const {nodeIds}=await cdp.send('DOM.querySelectorAll',{nodeId,selector:'p :not(:has(*))'});
  for(const [i,id] of nodeIds.entries()){
    const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId:id});
    rows[i].fonts=fonts.map(f=>[f.postScriptName,f.glyphCount,f.isCustomFont]);
  }
  return rows;
}
function errors(rows,width,on){
  const issues=[];
  if(rows.length!==expected.length)issues.push('count');
  rows.forEach((r,i)=>{
    const exp=expected[i], [l,t,x,b]=r.box;
    if(r.text!==exp?.text)issues.push('text'+(i+1));
    if(exp?.family && r.css.split(',')[0].replaceAll('"','')!==exp.family)issues.push('slot'+(i+1));
    if(i===5 && (r.style!=='italic'||+r.weight<600))issues.push('boldItalic');
    if(i===10 && r.fonts.some(f=>f[2]&&f[0]==='AuditTriangle')!==on)issues.push('fontURL');
    if(l<0||x>width||x<=l||b<=t||!r.visible||(i&&t<rows[i-1].box[3]))issues.push('bounds'+(i+1));
  });
  return issues;
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 for(const mode of ['true','false'])for(const engine of ['js','go']){
  const dir=root+'/'+mode+'/Fonts-'+engine,on=mode==='true';
  const page=await browser.newPage(),cdp=await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  let fault='';
  await page.route('**/*',route=>{
    const file=dir+new URL(route.request().url()).pathname;
    if(fault==='fontURL'&&file.endsWith('.ttf'))return route.abort();
    if(file.endsWith('.xhtml')){
      let body=fs.readFileSync(file,'utf8');
      if(fault==='text14')body=body.replace(/✔(?=[^✔]*α)/,'✘');
      if(fault==='text3')body=body.replace('q́','q');
      return route.fulfill({body,contentType:'application/xhtml+xml'});
    }
    return route.fulfill({path:file});
  });
  const result={chrome:browser.version(),cases:{},faults:{}};
  for(const width of [320,390,768])for(const scale of [100,125,150,200]){
    await page.setViewportSize({width,height:1800});
    await page.goto('http://audit.invalid/EPUB/'+(engine==='js'?'Text':'text')+'/ch001.xhtml');
    await page.addStyleTag({content:'html{font-size:'+16*scale/100+'px!important}'});
    const rows=await read(page,cdp),key=width+'-'+scale;
    result.cases[key]={rows,errors:errors(rows,width,on)};
    await page.screenshot({path:dir+'-'+key+'.png',clip:{x:0,y:0,width,height:Math.ceil(rows.at(-1).box[3])+16}});
  }
  for(fault of on?['fontURL','text14','text3']:['text14','text3']){
    await page.reload();
    const rows=await read(page,cdp);
    result.faults[fault]=errors(rows,768,on);
  }
  fs.writeFileSync(dir+'.view.json',JSON.stringify(result,null,1));
  console.log(mode,engine,result.cases['320-100'].errors,result.faults);
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
