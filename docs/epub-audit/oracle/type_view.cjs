const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright'),root=path.resolve(process.argv[2]);
function measure(key){
  function chars(p){
    const result=[], walk=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
    for(let n;n=walk.nextNode();){
      const el=n.parentElement,css=getComputedStyle(el);
      if(el.closest('rt')) continue;
      for(let i=0;i<n.length;i++){
        const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+1);
        const b=r.getBoundingClientRect();
        result.push([n.data[i],...[b.left,b.top,b.right,b.bottom].map(x=>+x.toFixed(2)),
          el.closest('[lang]')?.getAttribute('lang'),css.direction,css.unicodeBidi,css.writingMode]);
      }
    }
    return result;
  }
  if(key==='Vertical')return [chars(document.querySelector('td')),getComputedStyle(document.querySelector('td span')).textOrientation];
  const ps=[...document.querySelectorAll('p')].filter(p=>!p.closest('table'));
  if(key==='C16')return ps.filter(p=>/^(مرحبا|שלום|السعر)/.test(p.textContent)).map(p=>[getComputedStyle(p).direction,chars(p)]);
  const rubies=[...document.querySelectorAll('ruby')].map(e=>{
    const rt=e.querySelector('rt'),b=rt.getBoundingClientRect(),a=chars(e);
    return [a.map(c=>c[0]).join(''),rt.textContent,b.left,b.top,b.right,b.bottom,a];
  });
  if(key==='C14')return rubies;
  const rows=[...ps,document.querySelector('td')].map(chars);
  const dot=getComputedStyle(ps[4].firstElementChild);
  return {rows,rubies,dir:getComputedStyle(ps[2]).direction,break:getComputedStyle(ps[0]).lineBreak,
    mark:dot.textEmphasisStyle,spacing:dot.letterSpacing,scripts:['sup','sub'].map(t=>ps[4].querySelector(t)?.textContent)};
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 for(const engine of ['js','go'])for(const key of process.argv.slice(3)){
  const folder=path.join(root,key+'-'+engine);
  const file=JSON.parse(fs.readFileSync(path.join(folder,'spine.json'))).find(f=>f.endsWith('/ch001.xhtml'));
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort());
  await page.goto(pathToFileURL(path.join(folder,file)).href);
  const data={version:browser.version()};
  if(key==='Type'){
    const session=await page.context().newCDPSession(page);
    await session.send('DOM.enable');await session.send('CSS.enable');
    const {root:doc}=await session.send('DOM.getDocument');
    data.fonts=[];
    for(const nodeId of (await session.send('DOM.querySelectorAll',{nodeId:doc.nodeId,selector:'p,td'})).nodeIds)
      data.fonts.push((await session.send('CSS.getPlatformFontsForNode',{nodeId})).fonts);
  }
  for(const w of ['Vertical','Type'].includes(key)?[320,390,768]:[390])for(const scale of ['Vertical','Type'].includes(key)?[100,125,150,200]:[100]){
    await page.setViewportSize({width:w,height:900});
    await page.evaluate(s=>{document.documentElement.style.setProperty('font-size',16*s/100+'px','important');return document.fonts.ready.then(()=>true)},scale);
    const id=w+'-'+scale;
    data[id]=await page.evaluate(measure,key);
    await page.screenshot({path:path.join(folder,id+'.png'),fullPage:key==='Type'});
  }
  if(key==='Type'){
    for(const fault of ['direction','ruby','space']){
      await page.reload();
      await page.evaluate(f=>{
        if(f==='direction')document.querySelectorAll('[dir=rtl]').forEach(e=>e.style.direction='ltr');
        if(f==='ruby')document.querySelector('rt').textContent='えき';
        if(f==='space'){
          const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
          for(let n;n=walk.nextNode();)n.data=n.data.replaceAll('\u00a0',' ');
        }
      },fault);
      data[fault]=await page.evaluate(measure,key);
    }
  }
  fs.writeFileSync(path.join(folder,'range.json'),JSON.stringify(data));
  await page.close();
 }
 }finally{await browser.close()}
})();
