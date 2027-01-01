import unittest,tempfile
from pathlib import Path
from unittest.mock import patch
from math_sample import make
from math_audit import source,audit,mathml,show,ET,equivalent

class MathAudit(unittest.TestCase):
    def setUp(self):
        self.folder=tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.src=Path(self.folder.name)/'Math.docx'
        make(self.src)
        self.rows=source(self.src)['body']
        self.output=[dict(cell=False,kind='OMML',anchor=s['anchor'],tree=s['tree'],status='structured') for s in self.rows]

    def check(self,other):
        with patch('math_audit.extract',side_effect=[{'body':self.output},{'body':other}]):
            return list(audit(self.src,['js','go']))

    def test_repeated_and_swapped(self):
        self.assertEqual([show(s['tree']) for s in self.rows[:3]],['fraction(a,b)','fraction(b,a)','fraction(a,b)'])
        self.assertTrue(all(r['verdict']=='ok' for r in self.check(self.output)))
        seq=self.output.copy()
        seq[0],seq[1]=seq[1],seq[0]
        self.assertIn('go-position',self.check(seq)[0]['verdict'])
        self.assertIn('go-omml',self.check(seq)[0]['verdict'])

    def test_missing_duplicate(self):
        for seq in (self.output[1:],self.output+[self.output[0]]):
            with self.assertRaises(AssertionError):self.check(seq)

    def test_roles(self):
        def tree(s):return mathml(ET.fromstring('<math xmlns="http://www.w3.org/1998/Math/MathML">'+s+'</math>'))
        args='<mi>x</mi><mi>i</mi>'
        self.assertNotEqual(tree('<msub>'+args+'</msub>'),tree('<msup>'+args+'</msup>'))
        self.assertNotEqual(tree('<mroot>'+args+'</mroot>'),tree('<mroot><mi>i</mi><mi>x</mi></mroot>'))
        self.assertNotEqual(tree('<mtable><mtr><mtd/><mtd><mi>x</mi></mtd></mtr></mtable>'),
                            tree('<mtable><mtr><mtd><mi>x</mi></mtd></mtr></mtable>'))
        self.assertNotEqual(equivalent(tree('<mi>a</mi><mo>+</mo><mi>b</mi>')),
                            equivalent(tree('<mi>a</mi><mo>−</mo><mi>b</mi>')))
