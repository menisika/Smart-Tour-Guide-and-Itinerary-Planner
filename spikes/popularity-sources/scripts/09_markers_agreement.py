"""Significance markers and Spearman agreement. Writes data/09_markers.json and data/09_place_df.pkl"""
import sys, json, glob, collections
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import *
import numpy as np, pandas as pd
from scipy.stats import spearmanr
df = pd.read_pickle(D + '04_df.pkl'); P = places()
out = {}
def dist(s):
    b = [0, 1, 2, 5, 10, 20, 10**9]; lab = ['0', '1', '2-4', '5-9', '10-19', '20+']
    return dict(pd.cut(s, [-1, 0, 1, 4, 9, 19, 10**9], labels=lab).value_counts().reindex(lab).astype(int))
for name, d in (('all_2808', df), ('in_city_2515', df[df.inCity])):
    o = {'items': len(d), 'heritage_P1435': int(d.herit_p1435.sum()), 'state_code_P632': int(d.p632.notna().sum()),
         'wikivoyage_sitelink': int(d.voyage.sum()), 'wikipedia_sitelinks_ge1': int((d.n_wp > 0).sum()),
         'wp_sitelinks_distribution': {k: int(v) for k, v in dist(d.n_wp).items()}, 'wp_sitelinks_median': float(d.n_wp.median()), 'wp_sitelinks_mean': round(float(d.n_wp.mean()), 2), 'wp_sitelinks_max': int(d.n_wp.max()),
         'wp_sitelinks_distribution_among_items_with_ge1': {k: int(v) for k, v in dist(d[d.n_wp > 0].n_wp).items()},
         'all_sitelinks_median': float(d.n_sitelinks.median()),
         'ids': {k: int(d[k].sum()) for k in ('g', 'ta', 'fsq', 'gis', 'ym')},
         'with_qrank': int(d.qrank.notna().sum()), 'qrank_by_wp_sitelinks_bucket_median': {str(k): float(v) for k, v in d[d.qrank.notna()].groupby(pd.cut(d.n_wp, [-1, 0, 1, 4, 9, 19, 10**9], labels=['0', '1', '2-4', '5-9', '10-19', '20+'])).qrank.median().items()}}
    out[name] = o
# heritage category from the state register (spike cache), joined by the P632 code
CAT = {}
for f in glob.glob('../minsk-city-data/data/web-cache/heritage.gov.by/*.txt'):
    try: d = json.load(open(f))
    except Exception: continue
    if isinstance(d, dict):
        for e in d.get('Exhibits', []):
            if e.get('Category'): CAT[e['Code']] = (e['Category'], e.get('IsUnesco'))
EN = {'без катэгорыі': 'no category', "аб'екты рэгіянальнага значэння": 'regional', "аб'екты нацыянальнага значэння": 'national', "аб'екты міжнароднага значэння": 'international', 'сусветны спіс спадчыны': 'world heritage list'}
h = df[df.p632.notna()].copy(); h['cat'] = h.p632.map(lambda c: EN.get(CAT.get(c, (None,))[0], CAT.get(c, (None,))[0]))
out['heritage_category_of_P632_items'] = {'items_with_P632': len(h), 'found_in_register_cache': int(h.cat.notna().sum()), 'by_category': h.cat.value_counts(dropna=False).astype(int).to_dict(),
    'by_category_in_city': h[h.inCity].cat.value_counts(dropna=False).astype(int).to_dict()}
RANK = {'no category': 1, 'regional': 2, 'national': 3, 'international': 4, 'world heritage list': 5}
df['hcat'] = df.p632.map(lambda c: EN.get(CAT.get(c, (None,))[0]) if c else None)
df['hord'] = df.hcat.map(RANK).fillna(0)
df.loc[df.herit_p1435 & df.hcat.isna(), 'hord'] = 1   # heritage in Wikidata, category unknown -> counted like 'no category'
df['herit'] = (df.herit_p1435 | df.p632.notna()).astype(int)
df.to_pickle(D + '09_df.pkl')
# Place-level unit: one row per routable Place linked to an item (tag or medium match); the QID with the largest QRank
rows = []
for r in P.itertuples():
    pass
tag = P[P.wikidata.notna()][['osm_type', 'osm_id', 'wikidata', 'kind', 'subkind', 'lon', 'lat', 'tour_attr', 'name']].rename(columns={'wikidata': 'qid'})
m = {s['setting']: s['matches'] for s in json.load(open(SPIKE + '11-matches.json'))}
mm = pd.DataFrame([(x['ref'].split('/')[0], int(x['ref'].split('/')[1]), x['qid']) for x in m['medium'] if x['is_place']], columns=['osm_type', 'osm_id', 'qid']).merge(P[['osm_type', 'osm_id', 'kind', 'subkind', 'lon', 'lat', 'tour_attr', 'name']], on=['osm_type', 'osm_id'])
lk = pd.concat([tag.assign(via='tag'), mm.assign(via='medium')]).merge(df[['qid', 'qrank', 'n_wp', 'n_sitelinks', 'herit', 'hord', 'voyage', 'inCity']], on='qid')
lk['q'] = lk.qrank.fillna(-1)
lk['tour_attr'] = lk.tour_attr.fillna(False).astype(bool)
pl = lk.sort_values('q', ascending=False).drop_duplicates(['osm_type', 'osm_id']).drop(columns='q')
pl.to_pickle(D + '09_place_df.pkl')
out['place_level'] = {'places_linked_to_an_item_in_set': len(pl), 'via_tag': int((pl.via == 'tag').sum()), 'via_medium_match': int((pl.via == 'medium').sum()), 'with_qrank': int(pl.qrank.notna().sum()),
                     'with_qrank_tag_only': int(((pl.via == 'tag') & pl.qrank.notna()).sum()), 'with_wikivoyage': int(pl.voyage.sum()), 'heritage': int(pl.herit.sum()), 'tourism_attraction': int(pl.tour_attr.sum())}
def sp(a, b):
    if len(set(a)) < 2 or len(set(b)) < 2: return {'n': len(a), 'rho': None, 'note': 'constant input'}
    r = spearmanr(a, b); return {'n': len(a), 'rho': round(float(r.statistic), 3), 'p': float(r.pvalue)}
S = {}
q = pl[pl.qrank.notna()]
S['places_QRank_vs_wikipedia_sitelinks'] = sp(q.qrank, q.n_wp)
S['places_QRank_vs_all_sitelinks'] = sp(q.qrank, q.n_sitelinks)
S['places_QRank_vs_heritage_flag'] = sp(q.qrank, q.herit)
S['places_QRank_vs_heritage_category_ordinal(0=none..5=world)'] = sp(q.qrank, q.hord)
qt = q[q.via == 'tag']
S['places_tag_only_QRank_vs_wp_sitelinks'] = sp(qt.qrank, qt.n_wp)
S['places_tag_only_QRank_vs_heritage_flag'] = sp(qt.qrank, qt.herit)
S['places_tag_only_QRank_vs_heritage_ordinal'] = sp(qt.qrank, qt.hord)
qh = q[q.herit == 1]; S['heritage_places_QRank_vs_category_ordinal'] = sp(qh.qrank, qh.hord)
qhc = q[q.hord >= 1]; S['heritage_places_QRank_vs_ordinal(1..5)'] = sp(qhc.qrank, qhc.hord)
S['places_QRank_vs_voyage_flag'] = sp(q.qrank, q.voyage.astype(int))
S['places_QRank_vs_tourism_attraction'] = sp(q.qrank, q.tour_attr.astype(int))
# items (not places) for comparison
qi = df[df.qrank.notna()]
S['items_in_set_QRank_vs_wp_sitelinks'] = sp(qi.qrank, qi.n_wp); S['items_in_set_QRank_vs_heritage_flag'] = sp(qi.qrank, qi.herit)
# sitelinks vs heritage on places
S['places_wp_sitelinks_vs_heritage_flag'] = sp(q.n_wp, q.herit)
out['spearman'] = S
out['place_hord_counts'] = q.hord.value_counts().sort_index().astype(int).to_dict()
out['place_qrank_median_by_hord'] = q.groupby('hord').qrank.median().to_dict()
out['place_qrank_median_by_kind'] = q.groupby('subkind').qrank.agg(['count', 'median']).round(0).to_dict('index')
json.dump(out, open(D + '09_markers.json', 'w'), ensure_ascii=False, indent=1, default=str); print(json.dumps(out, ensure_ascii=False, indent=1, default=str))
