// Self-contained WordprocessingML probes. No source document is needed.
import {zipDeflate} from '../scripts/lib/zip-minimal.mjs';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const o = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = 'http://schemas.openxmlformats.org/package/2006/relationships';
const escape = t => t.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const p = (runs, props = '') => '<w:p>'+(props ? '<w:pPr>'+props+'</w:pPr>' : '')+runs+'</w:p>';
const r = (t, prop = '', tag = 't') => '<w:r>'+(prop?'<w:rPr>'+prop+'</w:rPr>':'')+
  '<w:'+tag+' xml:space="preserve">'+escape(t)+'</w:'+tag+'></w:r>';
const sect = (mode='') => '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'+
  '<w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440" w:header="708" w:footer="708" w:gutter="0"/>'+
  (mode?'<w:textDirection w:val="'+mode+'"/>':'')+'</w:sectPr>';
const vsect = sect('tbRl');
const ea = (id,t,flags,style='') => r(t,style+'<w:eastAsianLayout w:id="'+id+'" '+flags+'/>');
const rot = (id,t,flags='') => ea(id,t,'w:vert="1" '+flags);
const two = (id,t,kind='none',style='',flags='') =>
  ea(id,t,'w:combine="1" w:combineBrackets="'+kind+'" '+flags,style);
const dates = r('框内日期为')+rot(71,'28')+r('日，编号')+rot(72,'LX')+r('，普通 Latin 与 123 随列排列。');
const tx = '<w:txbxContent>'+p(dates)+'</w:txbxContent>';
const vml = '<w:pict><v:shape id="Box" style="width:128pt;height:230pt" strokeweight="0.5pt">'+
  '<v:textbox style="layout-flow:vertical-ideographic">'+tx+'</v:textbox></v:shape></w:pict>';
const draw = '<w:drawing><wp:inline><wp:extent cx="1625600" cy="2921000"/><wp:docPr id="1" name="Box"/>'+
  '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'+
  '<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1625600" cy="2921000"/></a:xfrm>'+
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="6350"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>'+
  '</wps:spPr><wps:txbx>'+tx+'</wps:txbx><wps:bodyPr vert="eaVert" anchor="t"/></wps:wsp>'+
  '</a:graphicData></a:graphic></wp:inline></w:drawing>';
const box = p('<w:r><mc:AlternateContent><mc:Choice Requires="wps">'+draw+'</mc:Choice>'+
  '<mc:Fallback>'+vml+'</mc:Fallback></mc:AlternateContent></w:r>');
const first = '横排开头保持正常。', last = '横排结尾仍可继续阅读。';
const passage = '沿河的小径通向图书馆，早班列车从桥上经过。岸边柳树倒映在水中，读者翻开新书，接着上一页的故事。';
export const longText = '首列起点'+passage.repeat(48)+'中间定位'+passage.repeat(48)+'末列终点';
const mixed = t => p(r(first),sect())+p(r(t),vsect)+p(r(last))+sect();
const directions = r('日期')+rot(1,'08')+r('月')+rot(2,'27')+r('日，普通 Latin 和 123。');
const table = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2800"/></w:tblGrid><w:tr><w:tc>'+
  p(r('表内'))+'</w:tc></w:tr></w:tbl>';
const picture = p('<w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="4" name="probe"/>'+
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'+
  '<pic:blipFill><a:blip r:embed="img1"/></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="914400" cy="914400"/>'+
  '</a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>');
const fld = kind => '<w:r><w:fldChar w:fldCharType="'+kind+'"/></w:r>';
const ins = (t,pr) => r(t,pr,'instrText');
const field = (instr,cache='') => fld('begin')+instr+(cache?fld('separate')+r(cache):'')+fld('end');
const tall = '<w:sz w:val="38"/>';
const eq = p(r('框')+field(ins(' Eq ')+ins('\\O \\Ac ( ')+ins('□','<w:position w:val="-5"/><w:sz w:val="34"/>')+
  ins(' , 星 ) '))+field(ins('eQ\\o\\ac(◇,')+ins('7','<w:position w:val="2"/><w:sz w:val="13"/>')+ins(')')))+
  p(field(ins('EQ \\o \\AD (\\S\\up 6 (松柏) ; \\s\\DO 3 (长青) )')))+
  p(field(ins('EQ \\o\\ac(○,甲)'),'已有结果')+field(ins('eq \\f (2,3)'),'分数缓存'))+
  p(field(ins('EQ \\f(1,2)'))+field(ins('eq \\o\\ac(○,')+field(ins('DATE'),'未知')+ins('禾)'))+
  field(ins('eq \\o\\ac(□,甲乙)'))+field(ins('EQ \\o\\ad(\\s\\up 1234(a),\\s\\do 2(b))'))+
  field(ins('EQ \\o\\ac(○,<script>)'))+field(ins('eq '+'x'.repeat(4120))))+
  p('<w:fldSimple w:instr="EQ \\o\\ac(△,天)"/>');
export const fixtures = {
  angle:p(r('尖括号组：')+two(31,'山川湖海','angle')+r('之后的正文。'))+
    p(r('圆括号组：')+two(32,'上下齐平','round')+r('之后的正文。'))+
    p(r('方括号组：')+two(33,'春夏秋冬','square')+r('之后的正文。'))+
    p(r('花括号组：')+two(34,'天南地北','curly')+r('之后的正文。'))+
    p(r('无括号组：')+two(35,'东南西北')+r('之后的正文。'))+sect(),
  box:p(r('横排节内的独立竖排框'))+box+p(r(last))+sect(),
  vml:p('<w:r>'+vml+'</w:r>')+sect(),
  mixed:mixed('局部竖排短文，自上而下，从右向左。'),
  long:mixed(longText),
  volume:p(r(longText))+vsect,
  book:p(r('全书竖排首段。'))+p(directions)+p(r(passage))+vsect,
  multi:p(r('前节'),vsect)+p(r('后节'))+vsect,
  emptyTail:p(r('竖排末段'),vsect)+p('')+sect(),
  blankHead:p('',sect())+p(directions)+vsect,
  other:p(r('竖排一'),vsect)+p(r('竖排二'))+sect('tbLrV'),
  unknown:p(r('明确方向'),vsect)+p(r('缺末节信息')),
  image:picture+p('',sect())+p(directions)+vsect,
  table:table+p('',sect())+p(directions)+vsect,
  verticalTable:table+vsect,
  verticalImage:picture+vsect,
  horizontal:p(r('横排段落'))+sect(),
  rotate:p(r('日期')+rot(44,'12')+rot(45,'05')+rot(46,'AB')+r('。'))+
    p(r('开启')+rot(48,'2026','w:vertCompress="1"')+r('关闭')+rot(49,'2026','w:vertCompress="0"'))+
    p(ea(50,'普通','w:vert="0"')+two(51,'组合优先','square','','w:vert="1"'))+sect(),
  width:['ＡＢ汉字','１２34','ﾊﾝ字','简，a!文','a\u0301bc','👩‍🔬研究','😀ab','甲乙丙','①汉a','❤️xy'].map(
    (s,i)=>p(two(i+52,s))).join('')+
    p(two(80,'ABCD','curly','<w:b/>')+two(80,'双行','curly','<w:color w:val="C01234"/>'))+
    p(two(81,'同一')+r('隔')+two(81,'不同'))+p(two(81,'段落'))+
    p(two(82,'前后','round')+two(82,'分开','square'))+
    p(two(83,'短','angle'))+p(r('高行：')+two(84,'峰回路转','round',tall)+r('后文'))+
    p(two(86,'a')+two(86,'\u0301bc'))+p(two(87,'X')+two(87,'隐藏','none','<w:vanish/>')+two(87,'Y'))+
    p('<w:r><w:rPr><w:eastAsianLayout w:id="90" w:combine="1" w:combineBrackets="round"/></w:rPr>'+
      '<w:t>甲</w:t><w:br/><w:t>乙</w:t></w:r>')+sect(),
  eq:eq+sect(),
};
export function buildDocx(name) {
  const body=fixtures[name];
  if(!body)throw new Error('Unknown fixture '+name);
  const img=body.includes('img1');
  const files={
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
      '<Default Extension="png" ContentType="image/png"/>'+
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'+
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="'+rels+'"><Relationship Id="doc1" Type="'+o+'/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels':'<Relationships xmlns="'+rels+'"><Relationship Id="sty" Type="'+o+'/styles" Target="styles.xml"/>'+
      (img?'<Relationship Id="img1" Type="'+o+'/image" Target="media/dot.png"/>':'')+'</Relationships>',
    'word/styles.xml':'<w:styles xmlns:w="'+w+'"><w:docDefaults><w:rPrDefault><w:rPr>'+
      '<w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman"/><w:sz w:val="21"/>'+
      '<w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault></w:docDefaults>'+
      '<w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="Normal"/></w:style></w:styles>',
    'word/document.xml':'<w:document xmlns:w="'+w+'" xmlns:r="'+o+'" xmlns:v="urn:schemas-microsoft-com:vml" '+
      'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '+
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '+
      'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" mc:Ignorable="wps"><w:body>'+body+'</w:body></w:document>',
  };
  if(img)files['word/media/dot.png']=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  return zipDeflate(files);
}
