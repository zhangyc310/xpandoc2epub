// Repair only source-attested native OMML constructs lost on the TeX round trip.
import {inspectZip,zipText} from "../../../sites-docx/public/runtime/zip.mjs";
import {originalEntries,createZip} from "../../../sites-docx/public/runtime/zip-write.mjs";
import {parseXML} from "../../../sites-docx/public/runtime/document.mjs";
import {XMLSerializer} from "../../../sites-docx/public/runtime/vendor/xml.mjs";

const om="http://schemas.openxmlformats.org/officeDocument/2006/math";
const ml="http://www.w3.org/1998/Math/MathML";
const elements=n=>Array.from(n?.childNodes||[]).filter(c=>c.nodeType===1);
const direct=(n,k)=>elements(n).find(c=>c.namespaceURI===om && c.localName===k);
const text=n=>(n?.textContent||"").replace(/\s/g,"");
const atom=n=>n && ["mi","mn","mo"].includes(n.localName) && !elements(n).length;

function repair(source,fragment){
  const doc=parseXML(fragment,"Native MathML");
  const math=doc.documentElement;
  if(math.namespaceURI!==ml)return fragment;
  const root=elements(math)[0];
  const expr=root?.localName==="semantics"?elements(root)[0]:root;
  if(expr?.localName==="mfrac" && elements(source).length===1){
    const f=direct(source,"f");
    const style=direct(direct(f,"fPr"),"type")?.getAttributeNS(om,"val");
    const [num,den]=elements(expr);
    if(!style || !atom(num) || !atom(den) || !text(num) || !text(den) ||
       text(num)!==text(direct(f,"num")) || text(den)!==text(direct(f,"den")))return fragment;
    if(style==="noBar")expr.setAttribute("linethickness","0");
    else if(style==="lin" || style==="skw"){
      const row=doc.createElementNS(ml,"mrow");
      row.setAttribute("class","omml-"+style);
      const operand=(n,offset,key)=>{
        if(style==="lin")return n;
        const pad=doc.createElementNS(ml,"mpadded");
        pad.setAttribute("voffset",offset);
        pad.setAttribute(key,"+"+offset.replace("-",""));
        pad.appendChild(n);
        return pad;
      };
      const slash=doc.createElementNS(ml,"mo");
      slash.setAttribute("stretchy","false");
      slash.appendChild(doc.createTextNode(style==="lin"?"/":"⁄"));
      row.appendChild(operand(num,"0.3em","height"));
      row.appendChild(slash);
      row.appendChild(operand(den,"-0.2em","depth"));
      expr.parentNode.replaceChild(row,expr);
    }
    else return fragment;
    return new XMLSerializer().serializeToString(doc);
  }
  if(expr?.localName!=="mrow")return fragment;
  const parts=elements(source);
  if(parts.some(n=>n.localName==="sPre")){
    // TeX can bind a prescript to the previous infix operator. Validate
    // every slot and separator before replacing the entire flat sequence.
    const row=doc.createElementNS(ml,"mrow");
    const tokens=elements(expr);
    const matches=(node,slot)=>{
      if(!slot || !node || text(slot)!==text(node))return false;
      const children=elements(slot);
      if(children.length===1 && children[0].localName==="sSubSup"){
        const args=elements(node);
        return node.localName==="msubsup" && args.length===3 &&
          ["e","sub","sup"].every((k,i)=>matches(args[i],direct(children[0],k)));
      }
      return children.every(n=>n.localName==="r") &&
        (atom(node) || (node.localName==="mrow" && elements(node).every(atom)));
    };
    if(parts.length%2===0 || tokens.length!==parts.length+1)return fragment;
    for(let i=0;i<parts.length;i+=2){
      const pre=parts[i], holder=tokens[i], base=tokens[i+1];
      const [prefix,lo,hi]=elements(holder);
      if(pre.localName!=="sPre" || holder.localName!=="msubsup" || elements(holder).length!==3 ||
         !atom(prefix) || !text(base) || !matches(base,direct(pre,"e")) ||
         !matches(lo,direct(pre,"sub")) || !matches(hi,direct(pre,"sup")))return fragment;
      if(i){
        if(parts[i-1].localName!=="r" || prefix.localName!=="mo" ||
           !text(prefix) || text(prefix)!==text(parts[i-1]))return fragment;
        row.appendChild(prefix);
      }else if(text(prefix))return fragment;
      const multi=doc.createElementNS(ml,"mmultiscripts");
      multi.appendChild(base);
      multi.appendChild(doc.createElementNS(ml,"mprescripts"));
      for(const arg of [lo,hi])multi.appendChild(text(arg)?arg:doc.createElementNS(ml,"none"));
      row.appendChild(multi);
    }
    expr.parentNode.replaceChild(row,expr);
  } else {
    const op=elements(expr)[0];
    if(op?.localName!=="msubsup")return fragment;
    const args=elements(op);
    if(args.length!==3 || !args.every(atom))return fragment;
    const [blank,lo,hi]=args;
    // Only change an explicit Word limit placement with matching operator and bounds.
    const nary=elements(source)[0];
    if(nary?.localName!=="nary" || blank.localName!=="mo")return fragment;
    const pr=direct(nary,"naryPr");
    const symbol=direct(pr,"chr")?.getAttributeNS(om,"val") || "∫";
    if(direct(pr,"limLoc")?.getAttributeNS(om,"val")!=="undOvr" ||
       text(blank)!==symbol || !text(lo) || !text(hi) ||
       text(lo)!==text(direct(nary,"sub")) || text(hi)!==text(direct(nary,"sup")))return fragment;
    const limits=doc.createElementNS(ml,"munderover");
    blank.setAttribute("movablelimits","false");
    for(const child of args)limits.appendChild(child);
    expr.replaceChild(limits,op);
  }
  return new XMLSerializer().serializeToString(doc);
}
globalThis.repairNativeMath=(xml,m)=>repair(parseXML(xml,"OMML").documentElement,m);

// Match in OPF reading order, never count legacy objects or note formulas.
globalThis.restoreNativeMath=(output,input,events)=>{
  if(extra.lua?.length)return;
  const src=zipText(inspectZip(readBytes(input),{docx:true}),"word/document.xml");
  if(!src || !/(sPre|undOvr|:type\s+[^>]*(?:skw|lin|noBar)["'])/.test(src))return;
  const word=parseXML(src,"OMML");
  const formulas=Array.from(word.getElementsByTagNameNS(om,"oMath"));
  if(!formulas.length)return;
  const zip=inspectZip(readBytes(output));
  const opf=zip.entries.find(e=>e.name.endsWith(".opf"))?.name;
  if(!opf)return;
  const pkg=parseXML(zipText(zip,opf),"OPF");
  const files=new Map(Array.from(pkg.getElementsByTagName("item")).map(e=>[e.getAttribute("id"),e.getAttribute("href")]));
  const edits=new Map();
  let index=0,changed=0;
  for(const ref of Array.from(pkg.getElementsByTagName("itemref"))){
    const href=files.get(ref.getAttribute("idref"));
    if(!href?.endsWith(".xhtml"))continue;
    const path=opf.slice(0,opf.lastIndexOf("/")+1)+href;
    const xml=zipText(zip,path);
    if(!xml?.includes("<math"))continue;
    const tree=parseXML(xml.replace(/<!DOCTYPE html>/i,""),"Math chapter");
    const nodes=Array.from(tree.getElementsByTagNameNS(ml,"math"));
    let i=0;
    const next=xml.replace(/<math\b[^>]*>[\s\S]*?<\/math>/g,fragment=>{
      const node=nodes[i++];
      if(!node)return fragment;
      for(let p=node.parentNode;p?.nodeType===1;p=p.parentNode){
        if(/\blegacy-math\b/.test(p.getAttribute("class")||"") ||
           /^(footnote|endnote|rearnote)s?$/.test(p.getAttribute("epub:type")||""))return fragment;
      }
      const source=formulas[index++];
      if(!source)return fragment;
      const fixed=repair(source,fragment);
      if(fixed!==fragment)changed++;
      return fixed;
    });
    if(i!==nodes.length)return;
    if(next!==xml)edits.set(path,encode(next));
  }
  if(index!==formulas.length || !changed)return;
  writeBytes(output,createZip(originalEntries(zip,edits)).data);
  events.push({stage:"math",code:"NATIVE_MATH_RESTORED",severity:"info",count:changed});
};

// A legacy matrix already owns a scrolling wrapper. Reserve vertical ink for
// raised fractions and nested scripts when making the other math boxes scroll.
globalThis.mathReflowCss = `
math:not(.legacy-math span[style] > math) {
  max-width:100%; overflow-x:auto;
  padding-block:0.35em; margin-block:-0.35em;
}
`;

// Only a centered equation followed by a separate right tab stop. Preserve
// ordinary tabbed prose and let older readers keep the original tab styles.
const equationRow="p:has(> .docx-tab-stop:first-child > math:only-child):has(> .docx-tab-stop:nth-child(2):last-child)";
globalThis.mathReflowCss += `
${equationRow} {
  display:grid; grid-template-columns:minmax(0,1fr) auto;
  align-items:center; column-gap:0.5em;
}
${equationRow} > .docx-tab-stop {
  position:static; transform:none; text-align:center; min-width:0;
}
`;
