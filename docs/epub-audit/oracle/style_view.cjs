// Trusted Echo fixture only. No publication scripts or network.
const {chromium}=require('playwright'), fs=require('node:fs'), path=require('node:path');
const {pathToFileURL}=require('node:url'), assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]), out=path.resolve(process.argv[3]);
const spine=JSON.parse(fs.readFileSync(path.join(root,'audit/spine.json')));
fs.mkdirSync(out,{recursive:true});
function measure(){
  const runs=[...document.querySelectorAll('p *')].filter(s=>s.childElementCount===0 && s.textContent==='Echo');
  const marker=document.querySelector('.docx-list-marker');
  const rgb=s=>s.startsWith('rgb(')?s.match(/\d+/g).map(x=>(+x).toString(16).padStart(2,'0')).join('').toUpperCase():s;
  return [...runs,marker].map(el=>{
    const p=el.closest('p'), box=p.closest('.docx-p-box')||p.closest('.docx-p')||p.closest('.docx-list-item')||p;
    const css=getComputedStyle(el), b=getComputedStyle(box), line=getComputedStyle(p);
    const range=document.createRange(); range.selectNodeContents(el);
    const rect=range.getBoundingClientRect(), ancestors=[];
    let clipped=rect.left < -1 || rect.right>innerWidth+1, underline=false;
    for(let a=el;a;a=a.parentElement){
      const c=getComputedStyle(a), q=a.getBoundingClientRect();
      if(c.textDecorationLine.includes('underline')) underline=true;
      if(c.overflowX!=='visible' && (rect.left<q.left-1||rect.right>q.right+1)) clipped=true;
      if(c.overflowY!=='visible' && (rect.top<q.top-1||rect.bottom>q.bottom+1)) clipped=true;
      ancestors.push(a.localName+'.'+a.className);
    }
    const x=(rect.left+rect.right)/2, y=(rect.top+rect.bottom)/2;
    const visible=css.visibility==='visible' && rect.width>0 && rect.height>0;
    const scroll=scrollY;
    if(y>=innerHeight) scrollTo(0,y-innerHeight/2);
    const covered=!el.contains(document.elementFromPoint(x,y+scroll-scrollY));
    scrollTo(0,scroll);
    return {visible,covered,ancestors,table:!!el.closest('table'),list:!!el.closest('li'),text:el.textContent,
      font:css.fontFamily,sz:parseFloat(css.fontSize)*.75,color:rgb(css.color),b:+css.fontWeight>=600,
      i:css.fontStyle==='italic',u:underline,fill:rgb(b.backgroundColor),
      border:[b.borderLeftStyle,parseFloat(b.borderLeftWidth),rgb(b.borderLeftColor)],
      left:parseFloat(box.matches('.docx-list-item')?b.paddingLeft:b.marginLeft)*15,
      hanging:-parseFloat(b.textIndent)*15,line:parseFloat(line.lineHeight)/parseFloat(line.fontSize),
      rect:[rect.left,rect.top,rect.right,rect.bottom],clipped};
  });
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
 const page=await browser.newPage({javaScriptEnabled:false});
 await page.route(/^https?:/,r=>r.abort());
 for(const e of ['js','go']){
   const file=spine[(process.argv[5]||'Echo')+'-'+e].find(f=>f.endsWith('/ch001.xhtml'));
   await page.goto(pathToFileURL(file).href);
   const data={chrome:browser.version(),layouts:[]};
   for(const width of [390,320,768]) for(const scale of [100,125,150,200]){
     await page.setViewportSize({width,height:900});
     await page.evaluate(s=>document.documentElement.style.setProperty('font-size',s*16/100+'px','important'),scale);
     await page.evaluate(()=>document.fonts.ready);
     const rows=await page.evaluate(measure);
     assert.equal(rows.length,13);
     assert.deepEqual(rows.flatMap((r,i)=>r.table?[i]:[]),[9,10]);
     assert(rows[11].list && rows[12].list && rows[12].text==='1.');
     const overlaps=[];
     rows.forEach(({rect:[x,y,r,b]},i)=>rows.slice(0,i).forEach(({rect:[X,Y,R,B]},j)=>{
       if(Math.min(r,R)-Math.max(x,X)>1 && Math.min(b,B)-Math.max(y,Y)>1) overlaps.push([j,i]);
     }));
     data.layouts.push({width,scale,rows,overlaps});
     if(width===390 && scale===100 || width===320 && scale===200)
       await page.screenshot({path:path.join(out,e+width+'.png'),fullPage:true});
   }
   const rows=data.layouts[0].rows;
   await page.setViewportSize({width:390,height:900}); await page.reload();
   for(const [i,k,v] of [[5,'color','336699'],[4,'b',rows[4].b?'normal':'bold'],[6,'i','italic']]){
     const prop={color:'color',b:'font-weight',i:'font-style'}[k];
     await page.evaluate(([i,key,val])=>{
       const el=[...document.querySelectorAll('p *')].filter(s=>!s.childElementCount && s.textContent==='Echo')[i];
       el.style.setProperty(key,val,'important');
     },[i,prop,k==='color'?'#'+v:v]);
     (data.faults??=[]).push({i,k,rows:await page.evaluate(measure)});
     await page.reload();
   }
   fs.writeFileSync(path.join(out,e+'.json'),JSON.stringify(data));
   if(process.argv[4]==='test' && process.argv[5]==='DefaultOn'){
     assert.deepEqual(rows.slice(0,12).map(r=>r.b),[true,true,false,true,true,false,false,true,true,true,true,true]);
   } else if(process.argv[4]==='test'){
     assert.deepEqual(rows.slice(11).map(r=>r.color),['123456','551199']);
     assert.deepEqual(rows.slice(9,11).map(r=>[r.color,r.b]),[['885522',true],['156082',false]]);
     assert.deepEqual(rows.slice(1,7).map(r=>r.u),[true,true,true,true,false,false]);
   }
 }
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
