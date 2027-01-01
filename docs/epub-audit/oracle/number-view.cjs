// Controlled synthetic publications only. Compare identical viewport and text rectangles.
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const [root,out]=process.argv.slice(2);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:720},javaScriptEnabled:false});
  await page.route(/^https?:/,route=>route.abort());
  const results={};
  for(const phase of ['before','after'])for(const sample of ['Numbers','REG-02'])for(const engine of ['js','go']){
   const key=[phase,sample,engine].join('-');
   const file=path.resolve(root,key,'EPUB',engine==='js'?'Text':'text','ch001.xhtml');
   await page.goto(pathToFileURL(file).href);
   await page.evaluate(()=>document.fonts.ready);
   const data=await page.evaluate(()=>{
     const rows=Array.from(document.querySelectorAll('p'),p=>{
       const marker=p.querySelector('.docx-list-marker');
       const li=p.closest('li'),ol=li?.parentElement;
       const range=new Range();range.selectNodeContents(p);
       const boxes=Array.from(range.getClientRects(),r=>[r.left,r.right,r.top,r.bottom]);
       return {text:p.innerText,marker:marker?.innerText,ordinal:ol?(ol.start+Array.from(ol.children).indexOf(li)):null,boxes};
     });
     return {html:document.body.outerHTML,rows};
   });
   results[key]=data;
   await page.screenshot({path:path.join(out,key+'.png'),fullPage:true});
   if(phase==='after'){
     assert.equal(data.rows.length,sample==='Numbers'?13:5);
     let last=0;
     for(const r of data.rows){
       const boxes=r.boxes.filter(([l,h])=>h>l);
       assert(boxes.length && boxes.every(([l,h])=>l>=0 && h<=390),key+r.text);
       assert(Math.min(...boxes.map(b=>b[2]))>=last-1,key+r.text);
       last=Math.max(...boxes.map(b=>b[3]));
     }
     if(sample==='Numbers')assert.equal(data.rows.at(-1).ordinal,null);
     else assert.equal(data.rows[3].ordinal,1);
   }
  }
  fs.writeFileSync(path.join(out,'views.json'),JSON.stringify(results,null,2)+'\n');
 }finally{await browser.close()}
})();
