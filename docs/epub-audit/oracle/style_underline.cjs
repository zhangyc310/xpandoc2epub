const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:390,height:620},javaScriptEnabled:false});
    await page.route(/^https?:/,r=>r.abort());
    for(const [engine,dir] of [['js','Text'],['go','text']]){
      const file=path.resolve(process.argv[2],'C03-样式-'+engine,'EPUB',dir,'ch003.xhtml');
      await page.goto(pathToFileURL(file).href);
      const p=page.locator('p').filter({hasText:'基于强调字符再加下划线'});
      await p.screenshot({path:path.join(process.argv[3],engine+'-underline.png')});
    }
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
