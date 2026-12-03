"""Filter by the item's Wikidata class (P31 label keywords) on the labelled top 100. The keyword list was written after seeing the top 100: the result is optimistic."""
import sys, json
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import D
from labels_top100 import L
import pandas as pd
df = pd.read_pickle(D + '04_df.pkl'); d = df[df.qrank.notna()].sort_values('qrank', ascending=False).reset_index(drop=True)
KW = ['university', 'higher education', 'academy', 'ministry', 'enterprise', 'business', 'company', 'agency', 'brand', 'authority', 'court', 'prison', 'military', 'brigade',
      'association', 'organization', 'organisation', 'government', 'embassy', 'studio', 'church (', 'exarchate', 'disaster', 'attack', 'edition', 'death', 'shootout', 'literary work',
      'village', 'agrotown', 'microdistrict', 'governorate', 'voivodeship', 'district of', 'administrative', 'park', 'special economic', 'science park', 'rapid transit', 'metro station', 'airport', 'railway station', 'underground station', 'public prosecutor']
# 'park' is deliberately NOT used as an exclusion; removed below
KW.remove('park')
def bad(r): return any(k in c.lower() for c in r.classes for k in KW)
top = d.head(100).copy(); top['lab'] = top.qid.map(L); top['bad'] = top.apply(bad, axis=1)
keep = top[~top.bad]
out = {'class_filter_only': {'kept': len(keep), 'visitor_kept': int((keep.lab == 'V').sum()), 'visitor_lost': int(35 - (keep.lab == 'V').sum()), 'non_visitor_kept': int((keep.lab != 'V').sum()), 'labels_kept': keep.lab.value_counts().to_dict()}}
SIGHT = {'museum', 'theatre', 'place_of_worship', 'memorial', 'monument', 'park', 'attraction', 'historic_other', 'fountain', 'viewpoint', 'gallery', 'garden', 'nature_reserve', 'named_water', 'embankment', 'beach', 'marketplace'}
top['ok'] = top.apply(lambda r: (len(r.kinds) > 0 and not r.bad) or (not r.bad and r.herit_p1435), axis=1)
k2 = top[top.ok]; out['class_filter_and_(linked_or_heritage)'] = {'kept': len(k2), 'visitor_kept': int((k2.lab == 'V').sum()), 'non_visitor_kept': int((k2.lab != 'V').sum()), 'labels_kept': k2.lab.value_counts().to_dict()}
out['visitor_places_lost_by_class_filter'] = [(r.label, r.classes[:3]) for r in top[top.bad & (top.lab == 'V')].itertuples()]
out['non_visitor_kept_by_class_filter'] = [(r.label, r.lab, r.classes[:3]) for r in keep[keep.lab != 'V'].itertuples()]
json.dump(out, open(D + '05b_class_filter.json', 'w'), ensure_ascii=False, indent=1); print(json.dumps(out, ensure_ascii=False, indent=1))
