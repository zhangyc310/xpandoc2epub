import { inspectZip,zipText } from "../../../sites-docx/public/runtime/zip.mjs";
import { originalEntries,createZip } from "../../../sites-docx/public/runtime/zip-write.mjs";
import { parseXML } from "../../../sites-docx/public/runtime/document.mjs";
import { XMLSerializer } from "../../../sites-docx/public/runtime/vendor/xml.mjs";

// Pandoc emits optimistic defaults even for books with undescribed figures.
// Only retain claims supported by this actual publication.
function verifiedMetadata(source, visual, math) {
  const pkg=parseXML(source,"OPF discovery metadata");
  const md=pkg.getElementsByTagName("metadata")[0];
  if (!md) return source;
  const seen=new Set();
  for(const el of Array.from(md.getElementsByTagName("meta"))){
    const prop=el.getAttribute("property"), value=el.textContent.trim();
    if (prop==="schema:accessModeSufficient" || prop==="schema:accessibilityHazard" && value==="none" ||
        prop==="schema:accessibilityFeature" && ["alternativeText","structuralNavigation","readingOrder"].includes(value)){
      md.removeChild(el);
    }else seen.add(prop+"="+value);
  }
  const add=(property,value)=>{
    if (seen.has(property+"="+value))return;
    const el=pkg.createElementNS(md.namespaceURI,"meta");
    el.setAttribute("property",property);
    el.appendChild(pkg.createTextNode(value));
    md.appendChild(el);
  };
  if(visual)add("schema:accessMode","visual");
  if(math)add("schema:accessibilityFeature","MathML");
  if(![...seen].some(v=>v.startsWith("schema:accessibilityHazard=")))add("schema:accessibilityHazard","unknown");
  return new XMLSerializer().serializeToString(pkg);
}
globalThis.verifiedMetadata=verifiedMetadata;
globalThis.reviewMetadata = output=>{
  const zip=inspectZip(readBytes(output));
  const opf=parseXML(zipText(zip,"META-INF/container.xml"),"container").getElementsByTagName("rootfile")[0].getAttribute("full-path");
  let visual=false,math=false;
  for(const {name} of zip.entries){
    if(!name.endsWith(".xhtml"))continue;
    const source=zipText(zip,name);
    visual ||= /<(img|svg)\b/.test(source);
    math ||= /<math\b/.test(source);
  }
  const fixed=verifiedMetadata(zipText(zip,opf),visual,math);
  writeBytes(output,createZip(originalEntries(zip,new Map([[opf,encode(fixed)]]))).data);
};
