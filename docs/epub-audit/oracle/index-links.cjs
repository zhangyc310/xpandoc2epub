// Follow actual packaged links, including cross-chapter references.
const {chromium}=require('playwright');
const fs=require('node:fs'), path=require('node:path'), {pathToFileURL}=require('node:url');
const root=path.resolve(process.argv[2]);
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  const hits=[];
  try {
    const page=await browser.newPage({viewport:{width:390,height:620},javaScriptEnabled:false});
    await page.route(/^https?:/,route=>route.abort());
    for(const [key,files] of Object.entries(JSON.parse(fs.readFileSync(path.join(root,'spine.json'))))){
      if(!key.startsWith('C10-'))continue;
      for(const file of files){
        for(const id of ['docx-xe-3','docx-xe-7']){
          const selector='a[href$="#'+id+'"]';
          if(!fs.readFileSync(file,'utf8').includes('#'+id+'"'))continue;
          await page.goto(pathToFileURL(file).href);
          const a=page.locator(selector);
          if(!await a.count())continue;
          const url=await a.evaluate(e=>e.href);
          await a.click();
          await page.waitForURL(url,{timeout:5000});
          const y=await page.locator('#'+id).evaluate(e=>e.getBoundingClientRect().top);
          if(y< -1||y>620)throw Error(key+' '+id+' offscreen '+y);
          hits.push([key,path.basename(file),id,y]);
        }
      }
    }
    if(hits.length!==4)throw Error(JSON.stringify(hits));
    fs.writeFileSync(path.join(root,'links.json'),JSON.stringify(hits,null,2));
  }finally{await browser.close()}
})();
