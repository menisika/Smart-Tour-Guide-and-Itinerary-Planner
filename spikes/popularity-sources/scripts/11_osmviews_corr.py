"""Coverage of OSMViews on the Places, and Spearman vs QRank on a sample of 100 routable Places that have QRank (seed 20261203). Writes data/11_osmviews_corr.json"""
import sys, json, math
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import *
import numpy as np, pandas as pd
from scipy.stats import spearmanr
o = json.load(open(D + '10_osmviews.json')); pl = pd.read_pickle(D + '09_place_df.pkl'); P = places()
P['key'] = P.osm_type + '/' + P.osm_id.astype(str); P['ov'] = P.key.map(o['places']); P['ov3'] = P.key.map(o['places_max3x3'])
out = {'places': len(P), 'places_ov_gt0': int((P.ov > 0).sum()), 'places_ov3_gt0': int((P.ov3 > 0).sum()),
       'ov_quantiles_all_places': {str(q): round(float(P.ov.quantile(q)), 3) for q in (0, .1, .25, .5, .75, .9, .99, 1)},
       'ov_ln_to_weekly_views_per_km2_median': round(float(np.expm1(P.ov.median())), 1)}
pl['key'] = pl.osm_type + '/' + pl.osm_id.astype(str); pl['ov'] = pl.key.map(o['places']); pl['ov3'] = pl.key.map(o['places_max3x3'])
pl['ov_item'] = pl.qid.map(o['items'])
q = pl[pl.qrank.notna()].reset_index(drop=True)  # includes 43 Places whose item has no coordinates (no Wikidata-point value)
out['linked_places_with_qrank'] = len(q); out['of_them_ov_gt0'] = int((q.ov > 0).sum())
def sp(a, b):
    m = ~(pd.isna(a) | pd.isna(b)); a, b = a[m], b[m]
    r = spearmanr(a, b); return {'n': len(a), 'rho': round(float(r.statistic), 3), 'p': float(r.pvalue)}
rng = np.random.default_rng(20261203); idx = rng.choice(len(q), 100, replace=False); s = q.iloc[idx]
out['sample100'] = {'QRank_vs_OSMViews_at_place_point': sp(s.qrank, s.ov), 'QRank_vs_OSMViews_3x3_max': sp(s.qrank, s.ov3), 'QRank_vs_OSMViews_at_wikidata_point': sp(s.qrank, s.ov_item),
                    'sample_ov_gt0': int((s.ov > 0).sum()), 'sample_ov_median': round(float(s.ov.median()), 3)}
# bootstrap CI for the sample correlation and the whole set for comparison
rs = []
for _ in range(2000):
    b = s.iloc[rng.integers(0, 100, 100)]; rs.append(spearmanr(b.qrank, b.ov).statistic)
out['sample100']['bootstrap_95ci'] = [round(float(np.percentile(rs, 2.5)), 3), round(float(np.percentile(rs, 97.5)), 3)]
out['all_629'] = {'QRank_vs_OSMViews_at_place_point': sp(q.qrank, q.ov), 'QRank_vs_OSMViews_3x3_max': sp(q.qrank, q.ov3), 'QRank_vs_OSMViews_at_wikidata_point': sp(q.qrank, q.ov_item)}
# within-kind: sights vs the rest; and OSMViews vs distance to centre (it is a density: city centre dominates)
cd = P.set_index('key')
q['dist_centre'] = q.key.map(lambda k: None)
c = duckdb.connect(SPIKE + 'minsk.duckdb', read_only=True)
dc = {f'{a}/{b}': d for a, b, d in c.sql('select osm_type, osm_id, dist_centre_m from place').fetchall()}
q['dist_centre'] = q.key.map(dc)
out['all_629']['OSMViews_vs_distance_to_centre'] = sp(q.ov, -q.dist_centre); out['all_629']['QRank_vs_distance_to_centre'] = sp(q.qrank, -q.dist_centre)
# OSMViews on all Places vs. kinds: share of venues (cafes) etc. with ov>0 and the median
out['ov_by_kind_median'] = P.groupby('kind').ov.median().round(3).to_dict()
out['ov_distinct_values_in_sample'] = int(s.ov.nunique()); out['ov_distinct_values_all_places'] = int(P.ov.nunique())
out['sample_keys'] = list(s.key)
json.dump(out, open(D + '11_osmviews_corr.json', 'w'), indent=1); print(json.dumps({k: v for k, v in out.items() if k != 'sample_keys'}, indent=1))
