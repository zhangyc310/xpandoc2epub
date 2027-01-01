const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const [root,out]=process.argv.slice(2);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
 const page=await browser.newPage({viewport:{width:390,height:350},javaScriptEnabled:false});
 await page.route(/^https?:/,r=>r.abort());
 const data={};
 for(const phase of ['before','after'])for(const name of ['Grid','header-textbox-chart','namespace-prefix-w2'])for(const engine of ['js','go']){
   const key=[phase,name,engine].join('-');
   const input=path.resolve(root,phase,name+'-'+engine,'EPUB',engine==='js'?'Text':'text','ch001.xhtml');
   await page.goto(pathToFileURL(input).href);
   await page.evaluate(()=>document.fonts.ready);
   data[key]=await page.evaluate(()=>{
     const text=document.body.innerText;
     const cells=[...document.querySelectorAll('td,th')].map(el=>{
       const s=getComputedStyle(el);
       const r=new Range();r.selectNodeContents(el);
       const b=r.getBoundingClientRect(),c=el.getBoundingClientRect();
       return {text:el.innerText,span:el.rowSpan,fill:s.backgroundColor,pad:[s.paddingTop,s.paddingLeft],
         borders:[s.borderTop,s.borderRight,s.borderBottom,s.borderLeft],
         bounds:[c.left,b.left,b.right,c.right,b.top,b.bottom]};
     });
     return {text,cells,math:[...document.querySelectorAll('math mi')].map(n=>n.textContent),
       html:document.body.outerHTML};
   });
   await page.screenshot({path:path.join(out,key+'.png')});
   if(phase!=='after')continue;
   const {text,cells,math}=data[key];
   if(name==='Grid'){
     assert.deepEqual(cells.map(c=>c.text.trim()),['Alpha','Beta','Gamma','Delta','Echo']);
     assert.deepEqual(cells.slice(0,2).map(c=>c.fill),['rgb(204, 255, 221)','rgb(255, 221, 204)']);
     assert.equal(cells[2].span,2);
     assert.match(cells[2].borders[2],/0, 136, 0/);
     assert.match(cells[0].borders[1],/double.*0, 0, 255/);
     assert.match(cells[0].borders[0],/none/);
     for(const c of cells.slice(0,2))assert.equal(c.pad[0],'16px');
     for(const {bounds:[l,a,b,r]} of cells)assert(l<=a && a<b && b<=r && a>=0 && b<=390);
   }else if(name==='namespace-prefix-w2')assert.deepEqual(math,['x']);
   else assert(!text.includes('HeaderSecret') && text.split('BodyVisibleReg15').length===2);
 }
 fs.writeFileSync(path.join(out,'views.json'),JSON.stringify(data,null,2)+'\n');
 } finally {await browser.close()}
})();
