// Trusted regression publications only. The Python driver supplies spine order.
const {chromium}=require('playwright');
const fs=require('node:fs'), path=require('node:path'), {pathToFileURL}=require('node:url');
const root=path.resolve(process.argv[2]);
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:390,height:620},javaScriptEnabled:false});
    await page.route(/^https?:/,route=>route.abort());
    for (const [key,files] of Object.entries(JSON.parse(fs.readFileSync(path.join(root,'spine.json'))))) {
      const data=[];
      for(const file of files){
        await page.goto(pathToFileURL(file).href);
        await page.evaluate(()=>document.fonts.ready);
        const rows=await page.evaluate(()=>{
          const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT), rows=[];
          const blocks=new Map();
          let n;
          while((n=walker.nextNode())){
            const el=n.parentElement;
            if(el.closest('script,style,annotation'))continue;
            const css=getComputedStyle(el), p=el.closest('.docx-txbx-p,p,h1,h2,h3,h4,h5,h6')||el;
            const paragraph=getComputedStyle(p);
            const svgText=el.closest('svg text');
            let jc=paragraph.textAlign;
            if(svgText){
              const anchor=getComputedStyle(el.closest("textPath")||svgText).textAnchor;
              jc=anchor==='middle'?'center':anchor;
            }else if(jc==='justify'&&paragraph.textAlignLast==='justify'){
              jc='distribute';
            }
            const range=new Range();range.selectNodeContents(n);
            const block=svgText||el.closest('.docx-txbx-p,p,h1,h2,h3,h4,h5,h6,td,th')||el;
            if(!blocks.has(block))blocks.set(block,blocks.size);
            rows.push({block:blocks.get(block),ruby:!!el.closest('rt'),href:el.closest('a')?.getAttribute('href'),
              width:range.getBoundingClientRect().width,decoration:css.textDecorationLine,
              fixed:!!(svgText||el.closest('.docx-txbx-linked-cell')),svg:!!svgText,tag:el.localName,lang:el.closest('[lang]')?.lang,
              stack:!!el.closest('.docx-ea-row'),cap:!!el.closest('.docx-dropcap-drop,.docx-dropcap-margin'),text:n.data,visible:range.getClientRects().length>0&&css.visibility==='visible',
              sz:parseFloat(css.fontSize)*.75,b:Number(css.fontWeight)>=600,i:css.fontStyle!=='normal',
              color:el.closest('svg')?css.fill:css.color,jc,font:css.fontFamily,
              heading:/^h[1-6]$/.test(p.localName)?Number(p.localName[1])-1:null});
          }
          for(const table of document.querySelectorAll('table')){
            rows.push({text:'',fills:[...table.rows].map(tr=>[...tr.cells].map(td=>{
              for(let e=td;e;e=e.parentElement){
                const bg=getComputedStyle(e).backgroundColor;
                if(bg.startsWith('rgb('))return bg.match(/\d+/g).map(n=>Number(n).toString(16).padStart(2,'0')).join('').toUpperCase();
              }
              return null;
            }))});
          }
          const small=rows.filter(r=>r.sz<=6.76);
          if(small.length){
            const root=document.documentElement, prior=root.getAttribute('style');
            const size=parseFloat(getComputedStyle(root).fontSize);
            root.style.setProperty('font-size',size*4+'px','important');
            walker.currentNode=document.body;
            let i=0;
            while((n=walker.nextNode())){
              if(n.parentElement.closest('script,style,annotation'))continue;
              const row=rows[i++];
              if(row.sz<=6.76)row.zoomPt=parseFloat(getComputedStyle(n.parentElement).fontSize)*.75/4;
            }
            if(prior===null)root.removeAttribute('style');else root.setAttribute('style',prior);
          }
          if(rows.some(r=>r.text.includes('无样式段落：'))){
            const ordinary=[...document.querySelectorAll('p')].find(p=>p.textContent.startsWith('无样式段落：'));
            if(ordinary && ordinary.parentElement.classList.contains('docx-alignment')
                && parseFloat(getComputedStyle(ordinary).marginBottom)===0)throw Error('Lost default paragraph gap');
          }
          for (const img of document.querySelectorAll('.docx-img-crop img')) {
            const frame=img.parentElement.getBoundingClientRect(), rect=img.getBoundingClientRect();
            if(rect.width && rect.height) rows.push({text:'',crop:[
              (frame.left-rect.left)/rect.width,(frame.top-rect.top)/rect.height,
              (rect.right-frame.right)/rect.width,(rect.bottom-frame.bottom)/rect.height
            ].map(n=>Math.round(n*1000)/1000)});
          }
          return rows;
        });
        for(const row of rows)row.file=path.basename(file);
        data.push(...rows);
        if(key.startsWith('C17-') && rows.some(r=>r.text.includes('ulTrailSpace'))){
          const p=page.locator('p').filter({hasText:'ulTrailSpace'}).first();
          await p.evaluate(el=>el.scrollIntoView({block:'center'}));
          const result=await p.evaluate(el=>{
            const node=el.lastElementChild.lastChild;
            const r=new Range();r.selectNodeContents(node);
            const box=r.getBoundingClientRect();
            return {text:node.textContent,left:box.left,right:box.right,width:box.width,
              underlined:!!node.parentElement.closest('u')||getComputedStyle(node.parentElement).textDecorationLine.includes('underline')};
          });
          fs.writeFileSync(path.join(root,key+'-line.json'),JSON.stringify(result));
          await page.screenshot({path:path.join(root,key+'-line.png')});
        }
        for(const [prefix,selector,label] of [['C08-','svg text','drawing'],['C03-','table','cells']]){
          if(!key.startsWith(prefix))continue;
          const loc=page.locator(selector);
          if(!await loc.count())continue;
          const bounds=await loc.evaluateAll(els=>els.flatMap(el=>{
            const box=el.closest('svg')||el;
            const parent=box.getBoundingClientRect();
            return [...el.querySelectorAll('td,th'),...(el.localName==='text'?[el]:[])].map(c=>{
              const range=new Range();range.selectNodeContents(c);
              const rect=range.getBoundingClientRect();
              return [c.textContent,rect.left,rect.right,parent.left,parent.right,innerWidth];
            });
          }));
          fs.writeFileSync(path.join(root,key+'-bounds.json'),JSON.stringify(bounds));
          const target=label==='drawing'?loc.filter({hasText:'渐变艺术字'}).first():loc.first();
          if(await target.count()){
            await target.evaluate(el=>el.scrollIntoView({block:'center'}));
            await page.screenshot({path:path.join(root,key+'-'+label+'.png')});
          }
        }
        if(key.startsWith('C03-')&&rows.some(r=>r.text.includes('基于强调字符'))){
          await page.getByText('基于强调字符').first().evaluate(e=>e.scrollIntoView({block:'center'}));
          await page.screenshot({path:path.join(root,key+'-font.png')});
        }
        if(key.startsWith('C03-')){
          for(const [name,loc] of [['body',page.getByText('无样式段落：').first()],['table',page.locator('table').first()]]){
            if(!await loc.count())continue;
            await loc.evaluate(el=>el.scrollIntoView({block:'center'}));
            await page.screenshot({path:path.join(root,key+'-'+name+'.png')});
          }
        }
        if(key.startsWith('C03-') && rows.some(r=>r.text.includes('派生标题：基于'))){
          await page.screenshot({path:path.join(root,key+'.png')});
        }
        if(key.startsWith('C12-') && await page.getByText('新增项目').count()){
          await page.getByText('新增项目').first().evaluate(e=>e.scrollIntoView({block:'center'}));
          await page.screenshot({path:path.join(root,key+'.png')});
        }
        if(key.startsWith('Cascade-')&&rows.some(r=>r.text.includes('ImplicitNormal')))
          await page.screenshot({path:path.join(root,key+'.png')});
      }
      fs.writeFileSync(path.join(root,key+'.json'),JSON.stringify(data));
    }
  } finally {await browser.close()}
})();
