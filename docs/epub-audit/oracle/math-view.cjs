const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const [dir,out]=process.argv.slice(2);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 const data={};
 try {
  const page=await browser.newPage({viewport:{width:390,height:540},javaScriptEnabled:false});
  await page.route(/^https?:/,route=>route.abort());
  for(const [sample,index] of [['Math',3],['C13',4],['REG06',0],['Public',31]])for(const phase of ['before','after'])for(const engine of ['js','go']){
    const key=[phase,sample,engine].join('-');
    await page.goto(pathToFileURL(path.resolve(dir,key,'EPUB',engine==='js'?'Text':'text','ch001.xhtml')).href);
    await page.evaluate(()=>document.fonts.ready);
    const math=page.locator('math').nth(index);
    await math.evaluate(e=>e.scrollIntoView({block:'center'}));
    data[key]=await math.evaluate((e,[sample,index])=>{
      const list=Array.from(document.querySelectorAll('math'));
      return list.slice(index,index+(sample==='Math'?5:sample==='C13'?2:1)).map(node=>{
        const rect=n=>{const b=n.getBoundingClientRect();return [b.left,b.right,b.top,b.bottom]};
        const tokens=Array.from(node.querySelectorAll('mo,mi,mn,mtext')).filter(t=>t.textContent.trim()).map(t=>[t.textContent,...rect(t)]);
        return {xml:node.outerHTML,box:rect(node),tokens,overflow:tokens.some(([,l,r])=>l<0||r>390)};
      });
    },[sample,index]);
    await page.screenshot({path:path.join(out,key+'.png')});
  }
  fs.writeFileSync(path.join(out,'views.json'),JSON.stringify(data,null,2)+'\n');
 } finally {await browser.close()}
})();
