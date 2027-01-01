import unittest
from locate import Book,check_order

class Locator(unittest.TestCase):
    def book(self,source,target):
        ids=list(range(len(source)))
        meta={i:dict(p=i,rank=i,token=s,fallback=False) for i,s in enumerate(source)}
        rows=[dict(text=s,block=i,file='book.xhtml') for i,s in enumerate(target)]
        return Book(rows,ids,meta),ids,meta

    def test_identical_paragraphs(self):
        b,ids,m=self.book(['甲','甲','乙'],['甲','甲','乙'])
        check_order(b,ids,m)
        self.assertNotEqual(b.at[0],b.at[1])

    def test_deleted_copy(self):
        b,ids,m=self.book(['甲','甲','乙'],['甲','乙'])
        self.assertLess(len(b.at),len(ids))

    def test_extra_copy(self):
        b,ids,m=self.book(['甲','乙'],['甲','甲','乙'])
        self.assertNotIn(0,b.at)

    def test_reordered(self):
        b,ids,m=self.book(['甲','乙'],['乙','甲'])
        with self.assertRaises(ValueError):check_order(b,ids,m)

    def test_reused_range(self):
        b,ids,m=self.book(['甲','甲'],['甲','甲'])
        b.at[1]=b.at[0]
        with self.assertRaises(ValueError):check_order(b,ids,m)

    def test_fragmented(self):
        b,ids,m=self.book(['甲乙'],['甲','乙'])
        self.assertEqual(b.at[0][:2],(0,2))
