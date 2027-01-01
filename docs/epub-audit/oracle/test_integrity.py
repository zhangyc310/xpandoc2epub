import tempfile,unittest
from pathlib import Path
from zipfile import ZipFile
from integrity import inventory,publication,leaks,differences,separators,clean
from integrity_sample import make

class Integrity(unittest.TestCase):
    def test_word(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'input.docx'
            make(p)
            stories,private,unknown=inventory(p)
        text=''.join(s for _,s in stories['body'])
        self.assertEqual(len(private),8)
        self.assertFalse(unknown)
        self.assertNotIn('Hidden',text)
        self.assertNotIn('MovedPrivate',text)
        self.assertNotIn('Removed',text)
        self.assertIn('VisibleRightWebOverrideVisibleOverrideInsertedBetaMovedGamma',text)
        self.assertIn('😀αSpaceA\xa0B　C\u202fDHardA‑B\xadC\nLineDelta',text)
        self.assertEqual(text.count('RepeatEcho'),2)
        self.assertEqual(text.count('\t'),1)

    def test_package_outside_spine(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/'book.epub'
            with ZipFile(path,'w') as z:
                z.writestr('META-INF/container.xml','<container><rootfile full-path="book.opf"/></container>')
                z.writestr('book.opf','<package><manifest/><spine/></package>')
                z.writestr('unused.xhtml','<div hidden="hidden">Priv<span>ate</span>42</div>')
                z.writestr('nav.xml','<title>Priv&#97;te42</title>')
                z.writestr('cache.bin',b'\x00Private42')
            parts=publication(path)[1]
        row,=leaks(parts,[('body','p1/r1','delText','Private42')],'')
        self.assertEqual(row[-2],'residual')
        self.assertEqual(len(row[-1].split('|')),3)
        self.assertNotIn('Private42',str(row))

    def test_moves_and_duplicates(self):
        for output in ['甲乙','甲乙乙丙','乙甲丙']:
            self.assertTrue(list(differences('甲乙丙',output)))
        self.assertFalse(list(differences('甲乙丙','甲乙丙')))

    def test_distinct_space_kinds(self):
        self.assertEqual(clean('a b'),clean('a\xa0b'))
        self.assertEqual(next(separators('a\xa0b','a b'))[-1],'special-change')
        self.assertEqual(next(separators('a b','ab'))[-1],'no-text-gap')
