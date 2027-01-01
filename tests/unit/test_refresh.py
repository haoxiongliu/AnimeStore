import json, sys, unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
import refresh as r
from add_sources import merge_verified
from link_health import verdict,selection
from unittest.mock import patch

HAS_SNAPSHOT=(ROOT/'research/tracking-feed.json').exists() and (ROOT/'public/kaygez.json').exists() and (ROOT/'research/uploads.json').exists()

class Refresh(unittest.TestCase):
    def test_health(self):
        self.assertEqual(verdict(None,'missing','ok'),'basic')
        self.assertEqual(verdict(None,'missing','short'),'suspect')
        self.assertEqual(verdict('suspect','missing','unknown'),'suspect')
        self.assertEqual(verdict('suspect','missing','short'),'unavailable')
        self.assertEqual(verdict('unavailable','ok',None),'ok')
        self.assertEqual(verdict(None,'unknown',None),'unknown')
        now=1799000000000
        catalog={'test':dict(parts=[['BV1',1,None,1],['BV1',2,None,2],['BV2',1,None,3]]),
                 'single':dict(parts=[['BV4',1,None,1]]),
                 'skip':dict(parts=[['BV3',1,None,1]])}
        picked=selection(catalog,{'test','single'},{},now)
        self.assertEqual([(i['bv'],i['p']) for i in picked[:2]],[('BV1',1),('BV4',1)])
        self.assertEqual(len(selection(catalog,{'test'},{},now)),2)
        checked={'BV1:2':dict(state='ok',at=now-6000),'BV2:1':dict(state='ok',at=now-6000)}
        self.assertEqual([(i['bv'],i['p']) for i in selection(catalog,{'test'},checked,now)],[('BV1',1)])
    def test_repair_keeps_original_id(self):
        key='2026-10|示例'
        catalog={key:dict(id='group',parts=[['BV0123456789',5,100,5]],date=1700000000000)}
        out={}
        record=dict(key=key,bv='BV0123456790',published=1700000010000,pages=1,author='甲',
                    replaces=[[5,'BV0123456789',5]],episodes=[[5,1]])
        self.assertEqual(merge_verified([record],catalog,{key},out,1799000000000),1)
        self.assertEqual(out[key]['playbackIds']['BV0123456790:1'],'group-BV0123456789-5')
        self.assertEqual(out[key]['date'],1700000000000)
        self.assertEqual(out[key]['parts'],[['BV0123456790',1,None,5]])
        with self.assertRaises(ValueError):merge_verified([record],catalog,{key},out,1799000000000)
    def test_reviewed_links(self):
        k='2026-10|示例'
        catalog={k:dict(title='示例',season='2026-10')}
        out={}
        post=dict(key=k,bv='BV0123456789',author='甲',published=1700000000000,pages=2,episodes=[[11,1]])
        other=dict(post,bv='BV0123456790',author='乙',episodes=[[12,1]],segment='上')
        records=[post,other,dict(other,bv='BV0123456791',segment='下',basic=True)]
        now=1799000000000
        with self.assertRaises(ValueError):merge_verified(records,catalog,set(),out,now)
        self.assertEqual(merge_verified(records,catalog,{k},out,now),3)
        self.assertEqual(merge_verified(records,catalog,{k},out,now),0)
        self.assertEqual([p[3] for p in out[k]['parts']],[11,12,12])
        self.assertEqual(out[k]['basic'],['BV0123456791'])
        old=out[k]['id']
        self.assertEqual(merge_verified([dict(post,episodes=[[13,2]])],catalog,{k},out,now),1)
        self.assertEqual(out[k]['seen']['13'],now)
        self.assertEqual(out[k]['id'],old)
        with self.assertRaises(ValueError):merge_verified([dict(post,episodes=[[14,1]])],catalog,{k},out,now)
    def test_final(self):
        rows=[[n,100*n,1,30,4 if n==60 else 0] for n in range(49,61)]
        all_eps=set(range(1,13))
        self.assertEqual(r.complete(rows,all_eps,{12},6100)['count'],12)
        self.assertFalse(r.complete(rows,all_eps-{2},{12},6100))
        self.assertFalse(r.complete(rows,all_eps,{24},6100))
        self.assertFalse(r.complete(rows,all_eps,{12},6001))
        self.assertFalse(r.complete(rows+[[61,6200,1,30,0]],all_eps,{12},6100))
        rows[-1][-1]=0
        self.assertFalse(r.complete(rows,all_eps,{12},6100))
    @unittest.skipUnless(HAS_SNAPSHOT,'Requires local catalog snapshot')
    def test_completed_skipped(self):
        self.feed['completed']={self.key:dict(count=12)}
        self.assertEqual(r.merge(self.feed,[self.x],{},{self.key:'following'}),0)
    def test_seasonal_completion_after_first_source(self):
        key='2027-01|示例'
        row=dict(season='2027-01',title='示例',tvKey='2027-01|原名')
        feed=dict(rows=[row],automatic=[key])
        edits={key:dict(season=row['season'],title=row['title'],id='new',
                        parts=[['BV1',1,None,1],['BV1',2,None,2]])}
        state=dict(items={'1':[1,100,1,30,0],'2':[2,200,1,30,4]})
        def fixture(path,default=()):
            return state if path=='research/tv-schedule/99999.json' else default
        with patch.dict(r.tv.mapping,{row['tvKey']:[99999,'示例','原名']}), \
             patch('refresh.load',side_effect=fixture):
            self.assertEqual(r.completion(feed,edits,{},300)[key]['count'],2)
    def setUp(self):
        if not HAS_SNAPSHOT:return
        self.feed=r.load('research/tracking-feed.json')
        self.g=next(x for x in r.load('public/kaygez.json') if x['title']=='药屋少女的呢喃 第三季')
        self.key=r.identity(self.g)
        self.x=next(x for x in r.load('research/uploads.json') if x['bv_id']==self.g['parts'][-1][0])
        self.x['pages'].append(dict(title='(13)',page=13,id=123,duration=1440))
    @unittest.skipUnless(HAS_SNAPSHOT,'Requires local catalog snapshot')
    def test_update(self):
        out={}
        for status in ['paused','dropped','done']:
            self.assertEqual(r.merge(self.feed,[self.x],out,{self.key:status}),0)
        self.assertEqual(r.merge(self.feed,[self.x],out,{self.key:'following'}),1)
        self.assertEqual(out[self.key]['parts'][:-1],self.g['parts'])
        self.assertEqual(out[self.key]['parts'][-1],[self.x['bv_id'],13,123,13])
        self.assertEqual(r.merge(self.feed,[self.x],out,{self.key:'following'}),0)
        self.x.update(bv_id='BV0123456789',title='『药屋少女的呢喃 第三季』第14话',
                      pages=[dict(id=124,title='第14话',page=1,duration=1510)])
        self.assertEqual(r.merge(self.feed,[self.x],out,{self.key:'following'}),1)
        self.assertEqual(out[self.key]['parts'][-1][-1],14)
        self.x['pages'][0]['title']='第9话'
        self.assertEqual(r.merge(self.feed,[self.x],out,{self.key:'following'}),0)
    @unittest.skipUnless(HAS_SNAPSHOT,'Requires local catalog snapshot')
    def test_placeholder(self):
        out={}
        self.x.update(bv_id='BV0123456789',title='『脑洞学生会』第3话',
                      pages=[dict(id=121,title='第3话',page=1,duration=1460)])
        key='2026-10|学生会也有洞！'
        self.assertEqual(r.merge(self.feed,[self.x],out,{key:'following'}),1)
        self.assertEqual(out[key]['parts'][0][-1],3)
    def test_multi_page(self):
        with patch('refresh.fetch',side_effect=[([dict(id=30,pubtime=15)],True),([dict(id=20,pubtime=9)],True)]) as f,patch('time.sleep'):
            errors=[]
            self.assertEqual(len(r.recent({'a':dict(pubtime=10)},errors)),2)
            self.assertEqual(errors,[])
if __name__=='__main__':unittest.main()
