const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const [dir,out]=process.argv.slice(2);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 const data={};
 try {
  const page=await browser.newPage({viewport:{width:390,height:540},javaScriptEnabled:false});
  await page.route(/^https?:/,route=>route.abort());
  for(const [sample,index,count] of [['Complex',0,8],['C13-公式',4,2]])for(const phase of ['before','after'])for(const engine of ['js','go']){
    const key=[phase,sample,engine].join('-');
    await page.goto(pathToFileURL(path.resolve(dir,key,'EPUB',engine==='js'?'Text':'text','ch001.xhtml')).href);
    await page.evaluate(()=>document.fonts.ready);
    await page.locator('math').nth(index).evaluate(e=>e.scrollIntoView({block:'center'}));
    data[key]=await page.locator('math').evaluateAll((list,[index,count])=>list.slice(index,index+count).map(node=>{
      const rect=n=>{const b=n.getBoundingClientRect();return [b.left,b.right,b.top,b.bottom]};
      const tokens=Array.from(node.querySelectorAll('mo,mi,mn,mtext')).filter(t=>t.textContent.trim()).map(t=>[t.textContent,...rect(t)]);
      return {xml:node.outerHTML,box:rect(node),tokens,overflow:tokens.some(([,l,r])=>l<0||r>390)};
    }),[index,count]);
    await page.screenshot({path:path.join(out,key+'.png')});
  }
  fs.writeFileSync(path.join(out,'views.json'),JSON.stringify(data,null,2)+'\n');
  for(const [key,rows] of Object.entries(data)){
    if(!key.startsWith('after'))continue;
    if(rows.some(r=>r.overflow))throw Error(key);
    for(const [i,{tokens}] of rows.slice(0,2).entries()){
      const [n,slash,d]=tokens;
      if(tokens.length!==3||n[2]>slash[1]||slash[2]>d[1]||(i===0?Math.abs(n[3]-d[3])>1:d[3]-n[3]<3))throw Error(key+JSON.stringify(tokens));
    }
  }
 } finally {await browser.close()}
})();
