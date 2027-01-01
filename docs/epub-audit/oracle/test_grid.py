import unittest,tempfile
from pathlib import Path
from grid_sample import make
from word import read
from table import conflict

class Grid(unittest.TestCase):
    def test_weight(self):
        a=dict(val='single',sz='32')
        for v in ('double','dashed','none'):
            self.assertEqual(conflict(a,dict(val=v,sz='8'))[0],a)
        self.assertEqual(conflict(a,dict(val='nil'))[1],'nil')

    def test_table(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'grid.docx'
            make(p)
            rows=read(p)['tables'][0]
        a,b=rows[0]['cells']
        self.assertEqual(a['effective']['margin.top']['w'],'240')
        self.assertEqual([c['effective']['shd']['fill'] for c in [a,b]],['CCFFDD','FFDDCC'])
        self.assertIsNone(a['edges']['top'][0]['winner'])
        self.assertEqual(a['edges']['right'][0]['winner'],b['edges']['left'][0]['winner'])
        self.assertEqual(b['edges']['left'][0]['winner']['val'],'double')
        c=rows[1]['cells'][0]
        self.assertEqual(c['rowspan'],2)
        self.assertEqual(c['edges']['bottom'][0]['winner']['color'],'008800')
