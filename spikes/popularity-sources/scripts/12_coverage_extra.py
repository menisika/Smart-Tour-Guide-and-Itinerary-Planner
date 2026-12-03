"""Signal coverage per Place kind and a few extra correlations. Writes data/12_extra.json"""
import sys, json
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import *
import numpy as np, pandas as pd
from scipy.stats import spearmanr
pl = pd.read_pickle(D + '09_place_df.pkl'); P = places(); df = pd.read_pickle(D + '09_df.pkl')
P['key'] = P.osm_type + '/' + P.osm_id.astype(str); pl['key'] = pl.osm_type + '/' + pl.osm_id.astype(str)
P = P.merge(pl[['key', 'qid', 'qrank', 'n_wp', 'herit', 'via']].rename(columns={'herit': 'wd_herit'}), on='key', how='left')
P['linked'] = P.qid.notna(); P['has_q'] = P.qrank.notna()
P['herit_any'] = P.heritage.notna() | (P.wd_herit == 1); P['tour_attr'] = P.tour_attr.fillna(False).astype(bool)
P['wp_ge1'] = P.n_wp.fillna(0) > 0
P['any_open'] = P.has_q | P.herit_any | P.tour_attr
out = {}
g = P.groupby('kind').agg(places=('key', 'size'), linked=('linked', 'sum'), qrank=('has_q', 'sum'), heritage_any=('herit_any', 'sum'), tourism_attraction=('tour_attr', 'sum'), any_open_signal=('any_open', 'sum'))
out['by_kind'] = g.astype(int).to_dict('index'); out['total'] = g.sum().astype(int).to_dict()
# the sights only: the kinds most routes are built from
s = P[P.kind == 'sight']; out['sight_subkinds'] = s.groupby('subkind').agg(places=('key', 'size'), qrank=('has_q', 'sum'), heritage_any=('herit_any', 'sum'), tour_attr=('tour_attr', 'sum'), any_open=('any_open', 'sum')).astype(int).to_dict('index')
# places with heritage/attraction signal but no QRank (what the markers add)
out['no_qrank_but_marker'] = {'heritage_any_no_qrank': int((P.herit_any & ~P.has_q).sum()), 'tourism_attraction_no_qrank': int((P.tour_attr & ~P.has_q).sum()), 'either': int(((P.herit_any | P.tour_attr) & ~P.has_q).sum())}
# correlations restricted to visitor-kind linked places
def sp(a, b):
    m = ~(pd.isna(a) | pd.isna(b)); a, b = a[m], b[m]
    if a.nunique() < 2 or b.nunique() < 2: return None
    r = spearmanr(a, b); return {'n': int(len(a)), 'rho': round(float(r.statistic), 3)}
V = pl[pl.qrank.notna() & ~pl.subkind.isin(['notable_building'])]
out['spearman_non_building_places'] = {'QRank_vs_wp_sitelinks': sp(V.qrank, V.n_wp), 'QRank_vs_heritage_flag': sp(V.qrank, V.herit), 'QRank_vs_heritage_ordinal': sp(V.qrank, V.hord)}
B = pl[pl.qrank.notna() & pl.subkind.isin(['notable_building'])]
out['spearman_notable_building_places'] = {'QRank_vs_wp_sitelinks': sp(B.qrank, B.n_wp), 'QRank_vs_heritage_flag': sp(B.qrank, B.herit), 'QRank_vs_heritage_ordinal': sp(B.qrank, B.hord)}
H = pl[pl.qrank.notna() & (pl.herit == 1)]
out['spearman_heritage_places'] = {'n': len(H), 'wp_sitelinks_vs_category': sp(H.n_wp, H.hord), 'QRank_vs_category': sp(H.qrank, H.hord), 'QRank_vs_wp_sitelinks': sp(H.qrank, H.n_wp)}
out['median_qrank_heritage_by_category'] = H.groupby('hord').qrank.agg(['count', 'median']).to_dict('index')
# Place-level top 30 (distinct Places) by QRank
t = pl[pl.qrank.notna()].merge(df[['qid', 'label']], on='qid').sort_values('qrank', ascending=False)
out['place_top30'] = [(r.label, int(r.qrank), r.subkind, r.via) for r in t.head(30).itertuples()]
out['multi_place_qids'] = int(pl.groupby('qid').size().gt(1).sum())
json.dump(out, open(D + '12_extra.json', 'w'), ensure_ascii=False, indent=1, default=str); print(json.dumps(out, ensure_ascii=False, indent=1, default=str))
