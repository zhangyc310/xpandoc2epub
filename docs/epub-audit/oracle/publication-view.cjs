const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const dir=path.resolve(process.argv[2]), rows=[];
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
 const page=await browser.newPage({deviceScaleFactor:1});
 await page.route(/^https?:/,r=>r.abort());
 for(const book of fs.readdirSync(dir+'/reader')){
  const root=dir+'/reader/'+book;
  for(const file of fs.readdirSync(root,{recursive:true}).filter(f=>/(ch001|cover)\.xhtml$/.test(f))){
   const cover=file.endsWith('cover.xhtml');
   for(const width of [320,390,768])for(const scale of [100,125,150,200]){
    await page.setViewportSize({width,height:844});
    await page.goto(pathToFileURL(path.join(root,file)).href);
    await page.evaluate(scale=>document.documentElement.style.setProperty('font-size',scale+'%','important'),scale);
    await page.evaluate(async()=>{await document.fonts.ready;scrollTo(0,0);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});    const result=await page.evaluate(()=>{
     const boxes=[], walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
     function add(el,r){boxes.push([el, ...[r.x,r.y,r.right,r.bottom].map(Math.round)])}
     while(walker.nextNode()){
      const n=walker.currentNode;if(!n.data.trim() || n.parentElement.closest('style,script'))continue;
      const range=document.createRange();range.selectNodeContents(n);
      for(const rect of range.getClientRects())add(n.data,rect);
     }
     for(const img of document.querySelectorAll('img,image'))add('image',img.getBoundingClientRect());
     const bad=boxes.filter(([t,x,y,r,b],i)=>x<0||r>innerWidth||r<=x||b<=y||boxes.slice(0,i).some(([,a,c,d,e])=>Math.min(r,d)-Math.max(a,x)>2&&Math.min(b,e)-Math.max(c,y)>2));
     return {boxes,bad};
    });
    const shot=[book,cover?'cover':'body',width,scale].join('-')+'.png';
    await page.screenshot({path:dir+'/'+shot,fullPage:true});
    if(!cover){
      await page.getByText('Retour',{exact:true}).click({timeout:2000});
      result.click=await page.evaluate(()=>!!location.hash&&!!document.getElementById(decodeURIComponent(location.hash.slice(1))));
    }
    rows.push({book,file,width,scale,shot,...result});
   }
  }
 }
 } finally {fs.writeFileSync(dir+'/layout.json',JSON.stringify({version:browser.version(),rows},null,1));await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
