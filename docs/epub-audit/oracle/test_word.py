from tempfile import TemporaryDirectory
from pathlib import Path
import unittest
import sample
from word import read

class Cascade(unittest.TestCase):
    def setUp(self):
        with TemporaryDirectory() as d:
            path=Path(d)/'input.docx'
            sample.make(path)
            self.r={r['text']:r for r in read(path)['runs']}

    def test_default(self):
        self.assertEqual(self.r['ImplicitNormal']['effective'],self.r['ExplicitNormal']['effective'])
        self.assertEqual(self.r['ImplicitNormal']['effective']['color'],'125634')

    def test_trace(self):
        run=self.r['DirectLayer']
        self.assertEqual(run['trace']['sz'],[['docDefaults',12],['paragraph:Base',18],['character:Mark',15],['direct:r',12]])
        self.assertEqual(run['trace']['jc'],[['paragraph:Base','center'],['direct:p','right']])
        self.assertEqual(run['effective']['color'],'731284')
        self.assertFalse(run['effective']['b'])
        self.assertFalse(run['effective']['i'])
        self.assertEqual(run['effective']['eastAsia'],'宋体')

    def test_visibility(self):
        self.assertTrue(self.r['PrivateValue']['effective']['vanish'])
        self.assertFalse(self.r['VisibleOverride']['effective']['vanish'])

    def test_paragraph_mark(self):
        self.assertEqual(self.r['ParagraphMarkOnly']['effective']['sz'],12)
        self.assertNotIn('b',self.r['ParagraphMarkOnly']['effective'])

    def test_repeating_and_deleted_rows(self):
        from zipfile import ZipFile
        with TemporaryDirectory() as d:
            path=Path(d)/'table.docx'
            with ZipFile(path,'w') as z:
                z.writestr('word/document.xml',f'''<w:document xmlns:w="{sample.W}"><w:body>
                <w:tbl><w:tr><w:tc/></w:tr><w:sdt><w:sdtContent>
                <w:tr><w:tc><w:tbl><w:tr><w:tc/></w:tr></w:tbl></w:tc></w:tr>
                <w:tr><w:trPr><w:del/></w:trPr><w:tc/></w:tr>
                </w:sdtContent></w:sdt></w:tbl></w:body></w:document>''')
            self.assertEqual([len(t) for t in read(path)['tables']],[2,1])

    def test_switch_trace_distinguishes_explicit_off_from_missing(self):
        self.assertEqual(self.r['DirectLayer']['trace']['b'],
                         [['paragraph:Base',True,'raw=on'],['direct:r',False,'raw=0']])
        self.assertNotIn('b',self.r['ImplicitNormal']['trace'])

    def fixture(self,styles,body):
        from zipfile import ZipFile
        with TemporaryDirectory() as d:
            path=Path(d)/'cascade.docx'
            with ZipFile(path,'w') as z:
                z.writestr('word/styles.xml',f'<w:styles xmlns:w="{sample.W}">{styles}</w:styles>')
                z.writestr('word/document.xml',f'<w:document xmlns:w="{sample.W}"><w:body>{body}</w:body></w:document>')
            return read(path)

    def test_levels(self):
        for default,parent,child,char,direct,expected in [
            (0,1,1,None,None,True),(0,1,0,None,None,False),(0,1,None,1,None,False),
            (1,0,None,None,None,False),(1,0,None,0,None,True),(1,1,None,1,None,True),
            (0,1,None,1,1,True),(1,0,None,0,0,False)]:
            def b(x):return '' if x is None else f'<w:b w:val="{x}"/>'
            styles=f'''<w:docDefaults><w:rPrDefault><w:rPr>{b(default)}</w:rPr></w:rPrDefault></w:docDefaults>
            <w:style w:type="paragraph" w:styleId="P"><w:rPr>{b(parent)}</w:rPr></w:style>
            <w:style w:type="paragraph" w:styleId="Q"><w:basedOn w:val="P"/><w:rPr>{b(child)}</w:rPr></w:style>
            <w:style w:type="character" w:styleId="C"><w:rPr>{b(char)}</w:rPr></w:style>'''
            body=f'''<w:p><w:pPr><w:pStyle w:val="Q"/></w:pPr><w:r><w:rPr><w:rStyle w:val="C"/>
            {b(direct)}</w:rPr><w:t>probe</w:t></w:r></w:p>'''
            self.assertEqual(self.fixture(styles,body)['runs'][0]['effective']['b'],expected)

    def test_table_cascade(self):
        doc=self.fixture('''<w:style w:type="table" w:styleId="T">
          <w:tblStylePr w:type="firstCol"><w:rPr><w:b/></w:rPr><w:tcPr><w:shd w:fill="112233"/>
          <w:tcBorders><w:top w:val="double"/></w:tcBorders></w:tcPr></w:tblStylePr></w:style>
          <w:style w:type="table" w:styleId="U"><w:basedOn w:val="T"/>
          <w:tblStylePr w:type="firstRow"><w:rPr><w:b/></w:rPr></w:tblStylePr>
          <w:tblStylePr w:type="nwCell"><w:tcPr><w:shd w:fill="334455"/></w:tcPr></w:tblStylePr></w:style>''',
          '''<w:tbl><w:tblPr><w:tblStyle w:val="U"/><w:tblLook w:val="00A0"/></w:tblPr>
          <w:tr><w:tc><w:tcPr><w:shd w:fill="FFFFFF"/><w:tcBorders><w:left w:val="single"/></w:tcBorders></w:tcPr>
          <w:p><w:r><w:t>X</w:t></w:r></w:p></w:tc></w:tr></w:tbl>''')
        cell=doc['tables'][0][0]['cells'][0]
        self.assertEqual([v['fill'] for _,v in cell['trace']['shd']],['112233','334455','FFFFFF'])
        self.assertEqual(cell['effective']['border.top']['val'],'double')
        self.assertEqual(cell['effective']['border.left']['val'],'single')
        self.assertTrue(doc['runs'][0]['effective']['b'])

    def test_bands(self):
        from table import active_conditions,W
        from xml.etree.ElementTree import Element
        look=Element('look',{W+'val':'0620',W+'noHBand':'0'})
        def bands(row,*flags):return active_conditions(look,flags,row,1,5,4,2,2,1)
        self.assertEqual(bands(1),bands(2))
        self.assertEqual(bands(3),['wholeTable','band2Horz'])
        self.assertEqual(bands(3,Element('cnf',{W+'val':'000000100000'})),bands(1))
