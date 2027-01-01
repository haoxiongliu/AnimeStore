"""Offline contract checks. All writes are inside a temporary copy."""
import json
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
import importlib.util

ROOT = Path(__file__).resolve().parents[2]
HAS_CACHE = (ROOT/'research/uploads.json').exists() and (ROOT/'research/all-series.json').exists() and (ROOT/'public/fall.json').exists() and (ROOT/'research/season_cache').exists()
if HAS_CACHE:
    sys.path.insert(0, str(ROOT/'scripts'))
    import tikhub_sync as sync


@unittest.skipUnless(HAS_CACHE, 'Requires local catalog snapshot and season_cache')
class SyncTest(unittest.TestCase):
    def test_shape(self):
        bv = 'BV1L5MP6ZEhq'
        result = sync.catalog.read(sync.catalog.data/'season_cache'/bv)
        for response in (result, {'code':200,'data':{'code':0,'data':result}}, {'data':{'pages':result}}):
            rows = sync.normalize(response,bv)
            self.assertEqual(len(rows),len(result))
            self.assertEqual(set(rows[0]),{'page','cid','part'})
        for value in ({'code':429},[],result[1:],result+result,{'bvid':'other','pages':result},[{'page':1}]):
            with self.assertRaises(sync.LookupFailure):
                sync.normalize(value,bv)

    @patch('tikhub_sync.requests.get')
    def test_batch(self, get):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            base = sync.catalog.root
            (root/'public').mkdir()
            (root/'research').mkdir()
            (root/'scripts').mkdir()
            for name in ['scripts/build_catalog.py','public/fall.json','research/uploads.json','research/all-series.json']:
                shutil.copy(base/name,root/name)
            shutil.copytree(base/'research/season_cache',root/'research/season_cache')
            def load():
                spec = importlib.util.spec_from_file_location('temp_catalog',root/'scripts/build_catalog.py')
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                return module
            def refresh():
                sync.catalog = load()
                sync.catalog.publish()
            with patch.object(sync,'catalog',load()), patch.object(sync,'CACHE',root/'research/tikhub_parts'), patch.object(sync,'refresh',refresh):
                bv = 'BV1CAx76sEai'
                pages = next(v['pages'] for v in sync.catalog.uploads if v['bv_id']==bv)
                rows = [dict(page=p['page'],cid=p['id'],part=p['title']) for p in pages]
                rows.append(dict(page=len(rows)+1,cid='123456789',part='(6)'))
                get.return_value.status_code=200
                get.return_value.json.return_value={'code':200,'data':{'code':0,'data':rows}}
                def run():
                    return sync.synchronize('test-secret',[bv],threading.Event(),lambda text:None)
                run()
                get.assert_called_once_with(sync.URL,params={'bv_id':bv},headers={'Authorization':'Bearer test-secret'},timeout=(6,20),allow_redirects=False)
                self.assertNotIn(bv,sync.candidates())
                run()
                self.assertEqual(get.call_count,1)
                published = (root/'public/kaygez.json').read_text(encoding='utf8')
                self.assertNotIn('test-secret',published)
                g = next(g for g in json.loads(published) if g['title']=='寻找僵尸中')
                self.assertIn([bv,len(rows),123456789,6],g['parts'])
                self.assertTrue(g['checked'])
                get.return_value.status_code=402
                with self.assertRaises(sync.LookupFailure):
                    sync.synchronize('test-secret',sync.candidates()[:2],threading.Event(),lambda text:None)
                self.assertEqual(get.call_count,2)
                self.assertEqual(len(list(sync.CACHE.glob('*.json'))),1)

if __name__=='__main__':
    unittest.main()
