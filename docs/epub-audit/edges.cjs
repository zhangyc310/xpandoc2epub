const {chromium}=require('playwright'), fs=require('node:fs'), path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
 const b=await chromium.launch({channel:'chrome'});
 try{
 const page=await b.newPage({viewport:{width:390,height:620}});
 const dest=path.resolve(process.argv[2],'render');
 for(const engine of ['js','go']){
  for(const prefix of ['math-public','final-public','final-C02']){
   const file=fs.readdirSync(dest).find(f=>f.startsWith(prefix)&&f.endsWith(engine+'.epub'));
   const folder=path.join(dest,file);
   for(const name of fs.readdirSync(folder,{recursive:true}).filter(n=>/\/ch\d+\.xhtml$/.test(n))){
    await page.goto(pathToFileURL(path.join(folder,name)).href);
    const tabs=prefix.endsWith('C02');
    const anchor=page.getByText(tabs?'右对齐制表位与前导符':'matrix_2x1.bin').first();
    if(!await anchor.count())continue;
    await anchor.evaluate(e=>e.scrollIntoView({block:'center'}));
    const id=path.join(dest,prefix+'-'+engine);
    await page.screenshot({path:id+'.png'});
    if(tabs)continue;
    const result=await page.evaluate(()=>{
     const table=[...document.querySelectorAll('mtable')].find(t=>t.textContent.includes('regions'));
     let p=table;
     while(p&&getComputedStyle(p).overflowX!=='auto')p=p.parentElement;
     const left=table.getBoundingClientRect().left;
     if(p)p.scrollLeft=p.scrollWidth;
     return {left,right:table.getBoundingClientRect().right,scroll:p?.scrollLeft};
    });
    console.log(prefix,engine,result);
    await page.screenshot({path:id+'-right.png'});
    if(prefix==='final-public'&&!(result.left>=0&&result.right<=390&&result.scroll>0))process.exitCode=1;
   }
  }
 }
 }finally{await b.close()}
})();
