import unittest
from unittest.mock import patch
from math_audit import LEGACY,ZipFile,audit,source,ET,mathml,ML
from mtef import Reader

class NativeBinary(unittest.TestCase):
    def setUp(self):
        self.path=LEGACY/'public-samples.docx'
        self.items=source(self.path)['body']

    def test_public(self):
        self.assertEqual(len(self.items),37)
        self.assertEqual(self.items[3]['expected'],'fraction(2d,204d)⋅100%=0,98%')
        self.assertIn('∲',self.items[29]['expected'])
        self.assertIn('multi(c,pre(),b,a)',self.items[19]['expected'])

    def test_joint_failure(self):
        rows=[dict(cell=False,kind='legacy',anchor=s['anchor'],status='structured',
                   reduced=True,tree=s['tree']) for s in self.items]
        rows[3]['tree']=(('fraction',tuple('204d'),tuple('2d')),)
        with patch('math_audit.extract',return_value={'body':rows}):
            self.assertEqual(list(audit(self.path,['a','b']))[3]['verdict'],'js-mtef,go-mtef')

    def test_corrupt_header(self):
        with ZipFile(self.path) as z:data=z.read(self.items[0]['target'])
        with self.assertRaises(ValueError):Reader(data.replace(bytes.fromhex('1c0000000200f3c2'),b'X'*8))

    def test_skew(self):
        with self.assertRaises(ValueError):
            mathml(ET.fromstring('<math xmlns="'+ML[1:-1]+'"><mrow class="omml-skw"><mn>3</mn><mo>⁄</mo><mn>8</mn></mrow></math>'))
