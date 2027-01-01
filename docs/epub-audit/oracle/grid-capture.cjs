const {chromium}=require('playwright');
const fs=require('node:fs'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:620},javaScriptEnabled:false});
  await page.route(/^https?:/,route=>route.abort());
  const data={};
  for(const [key,files] of Object.entries(JSON.parse(fs.readFileSync(process.argv[2]+'/spine.json')))){
   if(!/^C\d\d-/.test(key))continue;
   data[key]=[];
   for(const file of files){
    if(!fs.readFileSync(file,'utf8').includes('<table'))continue;
    await page.goto(pathToFileURL(file).href);
    data[key].push(...await page.evaluate(()=>Array.from(document.querySelectorAll('table'),table=>
      Array.from(table.rows,row=>Array.from(row.cells).filter(c=>!c.matches('.docx-grid-spacer,.docx-tc-spacer')).map(c=>{
        const s=getComputedStyle(c);
        return {direction:getComputedStyle(table).direction,pattern:s.backgroundImage,span:c.colSpan,rowspan:c.rowSpan,fill:s.backgroundColor,
          padding:['Top','Right','Bottom','Left'].map(k=>parseFloat(s['padding'+k])),
          border:['Top','Right','Bottom','Left'].map(k=>s['border'+k])};
      })))));
   }
  }
  fs.writeFileSync(process.argv[3],JSON.stringify(data));
 }finally{await browser.close()}
})();
