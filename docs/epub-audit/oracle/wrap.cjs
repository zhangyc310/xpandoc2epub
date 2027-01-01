// Measure separators that have no ink at the default viewport.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const root=process.argv[2],spine=JSON.parse(fs.readFileSync(path.join(root,'spine.json')));
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage({javaScriptEnabled:false,viewport:{width:390,height:620}});
  await page.route(/^https?:/,r=>r.abort());
  const results=[];
  for(const [key,files] of Object.entries(spine)){
   if(!/^C(08|10)-/.test(key))continue;
   for(const file of files){
    await page.goto(pathToFileURL(file).href);
    for(const width of [390,1440]){
     await page.setViewportSize({width,height:620});
     const gaps=await page.evaluate(()=>{
       const result=[];
       for(const p of document.querySelectorAll('p')){
        const objects=p.querySelectorAll('svg,.docx-txbx-linked-cell');
        if(!p.textContent.includes('提交的订单金额为')&&objects.length<2)continue;
        const walk=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
        let t;
        while((t=walk.nextNode())){
          if(!/^ +$/.test(t.data)||t.parentElement.closest('svg'))continue;
          const range=new Range();range.selectNodeContents(t);
          const prefix=new Range();prefix.selectNodeContents(p);prefix.setEndBefore(t);
          if(!objects.length&&!prefix.toString().endsWith('订单金额为'))continue;
          const r=range.getBoundingClientRect();
          result.push([prefix.toString().slice(-10),t.length,r.left,r.right,r.width]);
        }
       }
       return result;
     });
     const linked=await page.evaluate(()=>[...document.querySelectorAll('.docx-txbx-linked')].map(el=>{
       const [a,b]=el.querySelectorAll('.docx-txbx-linked-cell');
       const left=a.getBoundingClientRect(),right=b.getBoundingClientRect();
       return {gap:Math.max(right.left-left.right,right.top-left.bottom),left:left.left,right:right.right};
     }));
     if(gaps.length)results.push([key,path.basename(file),width,gaps,linked]);
    }
   }
  }
  for(const engine of ['js','go']){
    const wide=results.filter(([key,,w])=>key.endsWith('-'+engine)&&w===1440);
    const drawing=wide.filter(([k])=>k.startsWith('C08-'));
    if(!wide.some(([k,,,g])=>k.startsWith('C10-')&&g.some(x=>x[4]>0)) ||
       drawing.flatMap(x=>x[3]).filter(x=>x[4]>0).length<13 ||
       !drawing.some(x=>x[4].some(box=>box.gap>0)))throw Error('Unconfirmed separators: '+engine);
  }
  fs.writeFileSync(path.join(root,'wrap.json'),JSON.stringify(results,null,1));
 }finally{await browser.close()}
})();
