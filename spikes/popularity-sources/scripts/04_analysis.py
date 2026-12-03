"""Join QRank, Wikidata markers, spike Places. Writes data/04_table.json (per item rows) and data/04_summary.json."""
import sys, json, collections, glob
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import *
import numpy as np, pandas as pd
I = items(); P = places(); wd = json.load(open(D + 'wd_items.json')); qr = json.load(open(D + 'qrank_items.json'))['qrank']
cl = json.load(open(D + 'p31_labels.json'))
NOT_WP = {'commonswiki', 'wikidatawiki', 'specieswiki', 'metawiki', 'mediawikiwiki', 'sourceswiki', 'incubatorwiki', 'outreachwiki', 'foundationwiki', 'wikimaniawiki', 'testwiki', 'testwikidatawiki', 'nostalgiawiki', 'wikitech'}
def is_wp(k): return k.endswith('wiki') and k not in NOT_WP
# heritage category from the spike's cache of heritage.gov.by (code -> category); not Wikidata
CAT = {}
for f in glob.glob('../minsk-city-data/data/web-cache/heritage.gov.by/*.txt'):
    try: d = json.load(open(f))
    except Exception: continue
    for e in d.get('Exhibits', []) if isinstance(d, dict) else []:
        CAT[e['Code']] = (e.get('Category'), e.get('IsUnesco'))
# Place <-> QID links
tag = P[P.wikidata.notna()][['osm_type', 'osm_id', 'wikidata']].rename(columns={'wikidata': 'qid'}); tag['via'] = 'osm_tag'
m = {s['setting']: s['matches'] for s in json.load(open(SPIKE + '11-matches.json'))}
rows = []
for x in m['medium']:
    if x['is_place']:
        t, i = x['ref'].split('/'); rows.append((t, int(i), x['qid'], 'matched_medium'))
mm = pd.DataFrame(rows, columns=['osm_type', 'osm_id', 'qid', 'via'])
links = pd.concat([tag, mm]).merge(P[['osm_type', 'osm_id', 'kind', 'subkind', 'tour_attr', 'name']], on=['osm_type', 'osm_id'])
links = links[links.qid.isin(wd.keys())]
rec = []
for x in I:
    q = x['qid']; w = wd[q]; c = w.get('claims', {}); sl = w.get('sitelinks', [])
    lk = links[links.qid == q]
    rec.append(dict(qid=q, inCity=bool(x.get('inCity')), label=x.get('labelEn') or x.get('labelRu') or x.get('labelBe') or w.get('labels', {}).get('en') or w.get('labels', {}).get('ru') or w.get('labels', {}).get('be') or q,
        qrank=qr.get(q), classes=[cl.get(k, k) for k in c.get('P31', [])], n_sitelinks=len(sl), n_wp=sum(is_wp(k) for k in sl),
        voyage=any(k.endswith('wikivoyage') for k in sl), herit_p1435=('P1435' in c), p632=(c.get('P632') or [None])[0],
        g=('P3749' in c), ta=('P3134' in c), fsq=('P1968' in c), gis=('P12487' in c), ym=('P13096' in c),
        kinds=sorted(set(lk.subkind)), kind=(lk.kind.iloc[0] if len(lk) else None), via=sorted(set(lk.via)), tour_attr=bool(lk.tour_attr.any()) if len(lk) else False))
df = pd.DataFrame(rec)
df['hcat'] = df.p632.map(lambda c: CAT.get(c, (None,))[0] if c else None)
df.to_pickle(D + '04_df.pkl')
df.drop(columns=[]).to_json(D + '04_table.json', orient='records', force_ascii=False)
print(len(df), df.inCity.sum(), df.qrank.notna().sum(), (df.inCity & df.qrank.notna()).sum(), len(links), links.qid.nunique())
print(links.via.value_counts().to_dict(), links[links.via == 'matched_medium'].qid.isin(tag.qid).sum())
print(len(CAT), collections.Counter(v[0] for v in CAT.values()))
