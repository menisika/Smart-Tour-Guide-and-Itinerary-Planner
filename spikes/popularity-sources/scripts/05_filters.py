"""Evaluate filters by the OSM kind of the matched Place on the manually labelled top 100. Writes data/05_filters.json"""
import sys, json, collections
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import D
from labels_top100 import L
import pandas as pd
df = pd.read_pickle(D + '04_df.pkl'); d = df[df.qrank.notna()].sort_values('qrank', ascending=False).reset_index(drop=True)
top = d.head(100).copy(); top['lab'] = top.qid.map(L)
NOTB = {'notable_building'}
SIGHT = {'museum', 'theatre', 'place_of_worship', 'memorial', 'monument', 'park', 'attraction', 'historic_other', 'fountain', 'viewpoint', 'gallery', 'garden', 'nature_reserve', 'named_water', 'embankment', 'beach', 'marketplace'}
F = {'F0 no filter': lambda r: True,
     'F1 linked to any routable Place': lambda r: len(r.kinds) > 0,
     'F2 linked Place of a visitor kind (not notable_building / artwork / plaque / venue)': lambda r: bool(set(r.kinds) & SIGHT),
     'F3 = F2 or heritage (P1435)': lambda r: bool(set(r.kinds) & SIGHT) or r.herit_p1435,
     'F4 linked Place is any sight/nature kind incl. notable_building': lambda r: r.kind in ('sight', 'nature')}
out = {}
for n, f in F.items():
    keep = top[top.apply(f, axis=1)]; vis = (keep.lab == 'V').sum()
    out[n] = {'kept_of_top100': len(keep), 'visitor_places_kept': int(vis), 'visitor_places_lost': int(35 - vis), 'non_visitor_kept': int(len(keep) - vis),
              'non_visitor_removed': int(65 - (len(keep) - vis)), 'labels_kept': dict(collections.Counter(keep.lab))}
# the whole item set: how many items pass each filter, and the re-ranked top 30
sets = {}
for n, f in F.items():
    k = d[d.apply(f, axis=1)].reset_index(drop=True); sets[n] = k
    out[n]['items_with_qrank_passing'] = len(k)
    out[n]['top30'] = [(r.qid, r.label, int(r.qrank), r.kinds[:2]) for r in k.head(30).itertuples()]
# coverage: how many linked Places (distinct) have a qrank
links_with_q = df[df.kinds.map(len) > 0]
out['linked_items'] = {'items_linked_to_a_place': len(links_with_q), 'with_qrank': int(links_with_q.qrank.notna().sum())}
json.dump(out, open(D + '05_filters.json', 'w'), ensure_ascii=False, indent=1)
for n in F: print(n, {k: v for k, v in out[n].items() if k != 'top30'})
for n in list(F)[2:4]:
    print('\n', n)
    for i, t in enumerate(out[n]['top30']): print(i + 1, t)
