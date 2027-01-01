// Only run on trusted fixtures. Provide Playwright via NODE_PATH.
const {chromium}=require('playwright'), fs=require('node:fs'), path=require('node:path');
const {execFileSync}=require('node:child_process'), {pathToFileURL}=require('node:url');
const base=path.resolve(process.argv[2]), dest=path.join(base,'render');
fs.mkdirSync(dest,{recursive:true});
async function run(browser){
 const page=await browser.newPage({viewport:{width:390,height:620}});
 const rows={};
 for(const dir of ['final','before','math','final-fixtures','fixtures']){
  for(const file of fs.readdirSync(path.join(base,dir)).sort()){
   if(!file.endsWith('.epub'))continue;
   const key=file.split('-')[0], engine=file.endsWith('js.epub')?'js':'go';
   const target=file.includes('public-samples')?'math':key==='C15'?'form':file.match(/field_(no|tracked)_instrText-/)?.[1];
   if(!target&&!(dir==='final'&&/^C\d\d$/.test(key)))continue;
   const folder=path.join(dest,dir+'-'+file);
   execFileSync('unzip',['-oq',path.join(base,dir,file),'-d',folder]);
   let section='intro';
   for(const name of fs.readdirSync(folder,{recursive:true}).sort().filter(n=>/\/ch\d+\.xhtml$/.test(n))){
    await page.goto(pathToFileURL(path.join(folder,name)).href);
    await page.evaluate(()=>document.fonts.ready);
    if(target){
     const loc=target==='math'?page.locator('math[display="block"],math').first():page.getByText(target==='form'?'复选框型窗体域':'Target B').first();
     if(await loc.count()){
      await loc.evaluate(e=>e.scrollIntoView({block:'center'}));
      const id=[dir,target,engine].join('-');
      await page.screenshot({path:path.join(dest,id+'.png')});
      console.log(id,JSON.stringify(await loc.boundingBox()));
     }
    }
    if(dir!=='final'||!key.startsWith('C'))continue;
    const result=await page.evaluate(section=>{
     const rows=[];
     const props='fontFamily fontSize fontWeight fontStyle color backgroundColor textDecorationLine verticalAlign letterSpacing direction writingMode display visibility textAlign textIndent lineHeight marginLeft marginRight paddingLeft borderTopStyle borderLeftStyle whiteSpace float'.split(' ');
     for(const el of document.body.querySelectorAll('*')){
      const tag=el.localName;
      if(['p','h1','h2','h3'].includes(tag))section=el.textContent.trim().match(/^C\d\d-\d\d/)?.[0]||section;
      const style=getComputedStyle(el);
      const text=Array.from(el.childNodes).filter(n=>n.nodeType===3).map(n=>n.data).join('').trim();
      const range=document.createRange();range.selectNodeContents(el);
      const rects=text?[...range.getClientRects()]:[];
      rows.push({section,tag,text,attrs:Object.fromEntries([...el.attributes].map(a=>[a.name,a.value])),
       style:Object.fromEntries(props.map(p=>[p,style[p]])),edge:rects.some(r=>r.left< -1||r.right>391)});
     }
     return {section,rows};
    },section);
    section=result.section;
    (rows[key+engine]??=[]).push(...result.rows);
   }
  }
 }
 fs.writeFileSync(path.join(dest,'styles.json'),JSON.stringify(rows));
}
(async()=>{const b=await chromium.launch({channel:'chrome'});try{await run(b)}finally{await b.close()}})();
