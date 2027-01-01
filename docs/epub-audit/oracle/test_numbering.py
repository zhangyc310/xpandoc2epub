import unittest,tempfile
from pathlib import Path
from number_sample import make
from numbering import inventory,format_value

class Numbering(unittest.TestCase):
    def test_instances(self):
        with tempfile.TemporaryDirectory() as folder:
            f=Path(folder)/'Numbers.docx'
            make(f)
            rows=list(inventory(f))
        self.assertEqual([r['expected'] for r in rows],'1. 1.5. a) 1.6. b) 2. 2.5. 1. 3. I) I.1. 4.'.split())
        self.assertIn('ListBase',rows[-1]['origin'])
        self.assertEqual(rows[-1]['text'],'Lima')
        self.assertEqual(rows[6]['action'],'override')

    def test_formats(self):
        for n,fmt,expected in [(4,'lowerRoman','iv'),(11,'chineseCounting','十一'),(2,'decimalEnclosedCircleChinese','②')]:
            self.assertEqual(format_value(n,fmt),expected)
        with self.assertRaises(ValueError):format_value(3,'unknown')
