"""Markdown fragments for the report -> data/frag_*.md"""
import sys, json
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import D
from labels_top100 import L
import pandas as pd
df = pd.read_pickle(D + '04_df.pkl'); d = df[df.qrank.notna()].sort_values('qrank', ascending=False).reset_index(drop=True)
NAME = {'V': 'visitor Place', 'org': 'organisation', 'event': 'event', 'admin': 'administrative unit', 'settle': 'settlement', 'transit': 'transit', 'prison': 'prison', 'work': 'literary work', 'amb': 'ambiguous'}
def esc(s): return str(s).replace('|', '/')
rows = ['| # | Item | QRank | Wikidata class (P31) | OSM kind of the linked Place | My label |', '|---:|---|---:|---|---|---|']
for i, r in d.head(30).iterrows():
    rows.append(f"| {i+1} | {esc(r.label)} ({r.qid}) | {int(r.qrank):,} | {esc(', '.join(r.classes[:2]))} | {', '.join(r.kinds) if r.kinds else 'no Place'} | {NAME[L[r.qid]]} |")
open(D + 'frag_top30.md', 'w').write('\n'.join(rows) + '\n')
rows = ['| # | Item | QRank | Why it is not a visitor Place |', '|---:|---|---:|---|']
for i, r in d.head(100).iterrows():
    if L[r.qid] != 'V': rows.append(f"| {i+1} | {esc(r.label)} ({r.qid}) | {int(r.qrank):,} | {NAME[L[r.qid]]} |")
open(D + 'frag_top100_not.md', 'w').write('\n'.join(rows) + '\n')
f = json.load(open(D + '05_filters.json'))
rows = ['| Filter on the top 100 | Kept | Visitor Places kept (of 35) | Non-visitor kept (of 65) |', '|---|---:|---:|---:|']
for k, v in f.items():
    if k.startswith('F'): rows.append(f"| {k} | {v['kept_of_top100']} | {v['visitor_places_kept']} | {v['non_visitor_kept']} |")
open(D + 'frag_filters.md', 'w').write('\n'.join(rows) + '\n')
m = json.load(open(D + '06_matching.json'))['rule_eval_on_osm_linked']
rows = ['| Radius | Rule | Tested | True item found | Recall | More than one item passes | Only wrong items pass |', '|---:|---|---:|---:|---:|---:|---:|']
for k, v in m.items():
    R, rule = k.split('/'); rows.append(f"| {R[1:]} m | {rule} | {v['tested']} | {v['true_item_found']} | {v['recall']:.1%} | {v['ambiguous(>1 item)']} | {v['only_wrong_items']} |")
open(D + 'frag_rules.md', 'w').write('\n'.join(rows) + '\n')
