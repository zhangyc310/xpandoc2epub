const {chromium}=require('playwright'), fs=require('fs'), path=require('path');
const {pathToFileURL}=require('url');
const root=process.argv[2];
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
 const p=await browser.newPage({javaScriptEnabled:false});
 await p.route(/^https?:/,r=>r.abort());
 async function capture(path){
   await p.waitForTimeout(100);
   await p.screenshot({path});
 }
 const grid={};
 const results={chrome:browser.version(),cases:[]};
 for(const sample of ['Wide','Grid'])for(const engine of ['go','js']){
   const key=sample+'-'+engine;
   const file=path.join(root,key,'EPUB',engine==='go'?'text':'Text','ch001.xhtml');
   await p.goto(pathToFileURL(file).href);
   grid[key]=await p.evaluate(()=>Array.from(document.querySelectorAll('table'),table=>
     Array.from(table.rows,row=>Array.from(row.cells).filter(c=>!c.matches('.docx-grid-spacer,.docx-tc-spacer')).map(c=>[...document.querySelectorAll('td,th')].indexOf(c)))));
   for(const width of [320,390,768])for(const scale of [100,125,150,200]){
     await p.setViewportSize({width,height:800});
     const result=await p.evaluate(async scale=>{
       document.documentElement.style.setProperty('font-size',16*scale/100+'px','important');
       await document.fonts.ready;
       const table=document.querySelector('table'), box=table.parentElement;
       const cells=[...document.querySelectorAll('td,th')], errors=[],rects=[],styles=[];
       const bounds=e=>e.getBoundingClientRect();
       const local=getComputedStyle(box).overflowX==='auto';
       if(local)box.scrollLeft=0;
       const pageOverflow=document.documentElement.scrollWidth-innerWidth;
       if(pageOverflow>0)errors.push('page');
       const range=new Range();
       for(const [id,c] of cells.entries()){
         const b=bounds(c),s=getComputedStyle(c);
         styles.push({fill:s.backgroundColor,direction:s.direction,span:c.colSpan,rowspan:c.rowSpan,pattern:s.backgroundImage,padding:['Top','Right','Bottom','Left'].map(k=>parseFloat(s['padding'+k])),border:[s.borderTop,s.borderRight,s.borderBottom,s.borderLeft]});
         const walker=document.createTreeWalker(c,NodeFilter.SHOW_TEXT);
         function check(r){
           if(!r.width||!r.height)return;
           if(r.left<b.left-1||r.right>b.right+1||r.top<b.top-1||r.bottom>b.bottom+1)errors.push('clip:'+id);
           for(const [i,l,t,h,d] of rects)if(i!==id&&Math.min(h,r.right)-Math.max(l,r.left)>1&&Math.min(d,r.bottom)-Math.max(t,r.top)>1)errors.push('collision:'+i+'/'+id);
           rects.push([id,r.left,r.top,r.right,r.bottom]);
         }
         while(walker.nextNode()){
           const n=walker.currentNode;
           if(!n.data.trim()||n.parentElement.closest('td,th')!==c||n.parentElement.closest('math'))continue;
           range.selectNodeContents(n);
           for(const r of range.getClientRects())check(r);
         }
         for(const e of c.querySelectorAll('img,math'))if(e.closest('td,th')===c){
           // The math scroll container has intentional negative margins and blank padding.
           // Compare its visible fraction, numerator and denominator with the cell.
           if(e.localName==='math'){
             for(const part of e.querySelectorAll('mfrac,mi,mn'))check(bounds(part));
           }else check(bounds(e));
           if(e.localName==='img'&&(!e.naturalWidth||Math.abs(e.width-2*e.height)>2))errors.push('image');
         }
       }
       const left=bounds(table).left;
       // Probe both ends of each text fragment, including numbers wider than the viewport.
       const hits=[];
       for(const [id,l,t,r,b] of rects){
         for(const x of [l+1,r-1]){
           if(local)box.scrollLeft=Math.max(0,x-innerWidth/2);
           const y=(b+t)/2,screen=x-box.scrollLeft;
           const hit=document.elementFromPoint(screen,y)?.closest('th,td')===cells[id];
           hits.push([id,screen,y,box.scrollLeft,hit]);
           if(!hit)errors.push('covered:'+id);
         }
       }
       if(local)box.scrollLeft=box.scrollWidth;
       const right=bounds(table).right,scroll=box.scrollLeft;
       if(left<-.5||right>innerWidth+.5)errors.push('unreachable');
       if(local)box.scrollLeft=0;
       return {hits,left,right,scroll,pageOverflow,errors:[...new Set(errors)],rects,styles,font:getComputedStyle(table.querySelector('span')).fontSize};
     },scale);
     if(width===390&&scale===100)grid[key]=grid[key].map(t=>t.map(r=>r.map(i=>result.styles[i])));
     delete result.styles;
     results.cases.push({key,width,scale,...result});
     if(width===320&&scale===200||width===390&&scale===100){
       const name=path.join(root,key+'-'+width+'-'+scale);
       await capture(name+'-left.png');
       if(sample==='Wide'){
         await p.evaluate(()=>{const t=document.querySelector('table');t.parentElement.scrollLeft=t.querySelector('img').getBoundingClientRect().x-innerWidth/2});
         await capture(name+'-media.png');
         await p.evaluate(()=>{document.querySelector('table').parentElement.scrollLeft=100000});
         await capture(name+'-right.png');
       }
     }
   }
 }
 fs.writeFileSync(path.join(root,'cells.json'),JSON.stringify(grid));
 fs.writeFileSync(path.join(root,'view.json'),JSON.stringify(results)+'\n');
 for(const c of results.cases.filter(x=>x.width===320&&[100,200].includes(x.scale)))console.log(c.key,c.font,c.left,c.right,c.scroll,c.pageOverflow,c.errors.slice(0,6));
 }finally{await browser.close()}
})();
