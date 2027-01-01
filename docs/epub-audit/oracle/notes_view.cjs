const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(process.argv[2]);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 const report={version:browser.version(),layout:[],clicks:[]};
 try {
 for(const key of fs.readdirSync(path.join(root,'reader'))){
  const dir=path.join(root,'reader',key);
  const files=fs.readdirSync(dir,{recursive:true}).filter(f=>/(ch\d+|notes)\.xhtml$/.test(f)).sort();
  for(const enabled of [false,true]){
   const page=await browser.newPage({javaScriptEnabled:enabled,viewport:{width:390,height:844}});
   await page.route(/^https?:/,r=>r.abort());
   page.setDefaultTimeout(2500);
   for(const f of files){
    const url=pathToFileURL(path.join(dir,f)).href;
    await page.goto(url);
    const refs=await page.locator('[role="doc-noteref"]').evaluateAll(ns=>ns.map(n=>[n.id,n.href]));
    for(const [id,target] of refs){
     const row={key,enabled,id,preview:false,closed:false,forward:false,back:false};
     report.clicks.push(row);
     try{
      await page.goto(url);
      const ref=page.locator('#'+id);
      await ref.evaluate(n=>n.scrollIntoView({block:'center'}));
      await ref.click();
      if(enabled && await page.locator('.xp-preview').count()){
       row.preview=await page.locator('.xp-copy').innerText();
       row.caption=await page.locator('.xp-actions').innerText();
       row.clipped=await page.locator('.xp-preview').evaluate(n=>{const r=n.getBoundingClientRect();return r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1||r.top<0});
       if(key.includes('Notes') && id===refs[0][0])await page.screenshot({path:path.join(root,key+'-'+path.basename(f)+'-popup.png')});
       await page.locator('.xp-close').click();
       row.closed=await page.locator('.xp-preview').count()===0 && await ref.evaluate(n=>n.getAttribute('aria-expanded')==='false' && document.activeElement===n);
       await ref.click();await page.locator('.xp-original').click();
      }
      await page.waitForURL(target);
      const visible=n=>{const r=n.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight&&r.left>=-1&&r.right<=innerWidth+1};
      const note=page.locator(new URL(target).hash);
      row.forward=await note.evaluate(visible);
      await note.locator('[role="doc-backlink"]').click();
      row.back=page.url()===url+'#'+id && await ref.evaluate(visible);
     }catch(e){row.error=e.message.slice(0,140)}
    }
    if(enabled)continue;
    await page.goto(url);
    for(const width of [320,390,768])for(const scale of [100,125,150,200]){
     await page.setViewportSize({width,height:844});
     const result=await page.evaluate(async scale=>{
      document.documentElement.style.setProperty('font-size',scale+'%','important');
      await document.fonts.ready;
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
      let left=Infinity,right=-Infinity,count=0,overlap=0;
      const lines=[];
      while(walker.nextNode()){
       const n=walker.currentNode;
       if(!n.nodeValue.trim()||n.parentElement.closest('script,style,annotation,math'))continue;
       const range=document.createRange();range.selectNodeContents(n);
       for(const r of range.getClientRects()){
        if(!r.width||!r.height)continue;
        left=Math.min(left,r.left);right=Math.max(right,r.right);count++;
        if(lines.some(t=>Math.min(r.right,t.right)-Math.max(r.left,t.left)>2&&Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>Math.min(r.height,t.height)*.55))overlap++;
        lines.push(r);
       }
      }
      return {left,right,count,overlap};
     },scale);
     report.layout.push({key,f,width,scale,...result});
     if(key.includes('Notes') && ((width===390&&scale===100)||(width===320&&scale===200)))
       await page.screenshot({path:path.join(root,key+'-'+path.basename(f)+'-'+width+'.png'),fullPage:true});
    }
    await page.setViewportSize({width:390,height:844});
   }
   await page.close();
  }
  fs.writeFileSync(path.join(root,'browser.json'),JSON.stringify(report,null,1));
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
