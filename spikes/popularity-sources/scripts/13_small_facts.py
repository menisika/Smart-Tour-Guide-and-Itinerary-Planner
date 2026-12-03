"""Small facts: items without QRank, items with commercial identifiers, examples of name misses. Writes data/13_small.json"""
import sys, json
sys.path.insert(0, __file__.rsplit('/', 1)[0])
sys.argv = ['x']
from common import *
import pandas as pd
df = pd.read_pickle(D + '09_df.pkl'); pl = pd.read_pickle(D + '09_place_df.pkl')
out = {}
nq = df[df.qrank.isna()]
out['no_qrank'] = {'items': len(nq), 'with_wp_sitelink': int((nq.n_wp > 0).sum()), 'no_wp_sitelink': int((nq.n_wp == 0).sum()), 'in_city': int(nq.inCity.sum())}
out['qrank_by_has_wp'] = {'items_wp0': int((df.n_wp == 0).sum()), 'items_wp0_with_qrank': int(((df.n_wp == 0) & df.qrank.notna()).sum()), 'items_wp1plus': int((df.n_wp > 0).sum()), 'items_wp1plus_with_qrank': int(((df.n_wp > 0) & df.qrank.notna()).sum())}
ids = df[df.g | df.ta | df.fsq | df.gis | df.ym]
out['items_with_ids'] = [(r.qid, r.label, r.g, r.ta, r.classes[:2], r.kinds) for r in ids.itertuples()]
out['places_linked_to_items_with_ids'] = int(pl.qid.isin(ids.qid).sum())
# name misses at R=100 for OSM-tag-linked places
import importlib.util
P = places(); I = {x['qid']: x for x in items() if x.get('lat') is not None}
L = P[P.wikidata.notna() & P.wikidata.isin(I.keys()) & P.name.notna()].head(400)
ex = []
for r in L.itertuples():
    it = I[r.wikidata]; labs = [it.get('labelBe'), it.get('labelRu'), it.get('labelEn')]
    ex.append((r.name, r.name_ru, r.name_en, labs, round(hav(r.lat, r.lon, it['lat'], it['lon']))))
import random; random.seed(1); out['name_vs_label_examples'] = random.sample([e for e in ex if not any(isinstance(l, str) and l.lower() == (e[0] or '').lower() for l in e[3])], 12)
out['names_equal_to_some_label_share'] = round(sum(1 for e in ex if any(isinstance(l, str) and l.lower() == (e[0] or '').lower() for l in e[3])) / len(ex), 3)
json.dump(out, open(D + '13_small.json', 'w'), ensure_ascii=False, indent=1, default=str); print(json.dumps(out, ensure_ascii=False, indent=1, default=str))
