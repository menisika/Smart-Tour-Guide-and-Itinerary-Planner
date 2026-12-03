"""Measure Place <-> Wikidata coordinate offsets, homonyms within 300 m, and name+distance rules. Writes data/06_matching.json"""
import sys, re, json, math, unicodedata, difflib, collections
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import *
import numpy as np
P = places(); I = {x['qid']: x for x in items() if x.get('lat') is not None}
STOP = r'\b(вуліца|вулица|улица|вул|ул|праспект|проспект|пр-т|пр|завулак|переулок|пер|плошча|площадь|пл|парк|сквер|скверы|помнік|памятник|мемарыял|мемориал|царква|церковь|храм|касцёл|костел|музей|кафэ|кафе|рэстаран|ресторан|бар|магазин|крама|будынак|здание|дом|дом\s)\b'
import functools
@functools.lru_cache(maxsize=None)
def norm_basic(s):
    if not s: return ''
    s = unicodedata.normalize('NFKC', s).lower()
    s = re.sub(r"[ёЁ]", 'е', s); s = s.replace('ё', 'е')
    return re.sub(r'\s+', ' ', re.sub(r'[^\w\s]', ' ', s)).strip()
BE2RU = str.maketrans({'і': 'и', 'ў': 'у', 'ґ': 'г', 'ё': 'е', 'ʼ': '', '’': '', "'": '', 'щ': 'щ'})
@functools.lru_cache(maxsize=None)
def norm_be_ru(s):
    s = norm_basic(s).translate(BE2RU)
    return re.sub(r'\s+', ' ', s)
@functools.lru_cache(maxsize=None)
def norm_generic(s):
    s = norm_be_ru(s); s = re.sub(STOP, ' ', s); return re.sub(r'\s+', ' ', s).strip()
# be/ru spelling collapses of the same word (e.g. 'ю','я' stay); additional: 'дз'->'д','ц'->'ц' are not safe; leave out.
def names_of_place(r): return [x for x in {r['name'], r['name_be'], r['name_ru'], r['name_en']} if isinstance(x, str) and x]
def names_of_item(q):
    it = I[q]; return [x for x in {it.get('labelBe'), it.get('labelRu'), it.get('labelEn'), it.get('be'), it.get('ru'), it.get('en')} if x]
def sim(a, b):
    if not a or not b: return 0.0
    ta, tb = set(a.split()), set(b.split())
    j = len(ta & tb) / len(ta | tb) if ta | tb else 0
    return max(j, difflib.SequenceMatcher(None, a, b).ratio())
out = {}
# ---- 1. offsets of the OSM-linked pairs (the place's wikidata tag is the ground truth)
L = P[P.wikidata.notna() & P.wikidata.isin(I.keys())].copy()
L['d'] = [hav(r.lat, r.lon, I[r.wikidata]['lat'], I[r.wikidata]['lon']) for r in L.itertuples()]
def q(a, ps=(5, 25, 50, 75, 90, 95, 99)): return {f'p{p}': round(float(np.percentile(a, p)), 1) for p in ps}
out['linked_pairs'] = {'n': len(L), 'places_with_wikidata_tag': int(P.wikidata.notna().sum()), 'tag_qid_not_in_items': int((P.wikidata.notna() & ~P.wikidata.isin(I.keys())).sum()),
    'dist_m': q(L.d), 'under_50': int((L.d < 50).sum()), 'under_100': int((L.d < 100).sum()), 'under_150': int((L.d < 150).sum()), 'under_300': int((L.d < 300).sum()), 'over_1000': int((L.d > 1000).sum())}
out['linked_by_kind'] = {k: {'n': int(len(g)), 'median_m': round(float(g.d.median()), 1), 'p90_m': round(float(g.d.quantile(.9)), 1)} for k, g in L.groupby('subkind') if len(g) >= 10}
# strict matches of the spike
m = json.load(open(SPIKE + '11-matches.json'))
out['spike_matches'] = {}
for s in m:
    ds = np.array([x['dist'] for x in s['matches'] if x['is_place']])
    out['spike_matches'][s['setting']] = {'places': len(ds), 'dist_m': q(ds) if len(ds) else None}
# ---- 2. homonyms within 300 m
N = P[P.name.notna()].reset_index(drop=True)
lat0 = 53.9; kx = 111320 * math.cos(math.radians(lat0)); ky = 110574
xy = np.c_[N.lon * kx, N.lat * ky]
from scipy.spatial import cKDTree
tree = cKDTree(xy); pairs = tree.query_pairs(300.0, output_type='ndarray')
def homonyms(keyf, label, mask=None):
    keys = [keyf(n) for n in N.name]; cnt = collections.Counter(); has = set(); pg = 0
    for i, j in pairs:
        if keys[i] and keys[i] == keys[j]: has.add(i); has.add(j); pg += 1
    byk = collections.Counter(N.kind[i] for i in has)
    return {'places_with_a_twin': len(has), 'share_of_named': round(len(has) / len(N), 4), 'pairs': pg, 'by_kind': dict(byk)}
out['named_places'] = len(N)
out['homonyms_300m'] = {'raw_name': homonyms(lambda s: s, 'raw'), 'normalised_be_ru': homonyms(norm_be_ru, 'n'), 'normalised_no_generic': homonyms(norm_generic, 'g')}
# per-subkind twin share (normalised)
keys = [norm_be_ru(n) for n in N.name]; has = set()
for i, j in pairs:
    if keys[i] and keys[i] == keys[j]: has.add(i); has.add(j)
sub = collections.Counter(N.subkind[i] for i in has); tot = collections.Counter(N.subkind)
out['homonyms_300m']['by_subkind_share'] = {k: [sub[k], tot[k]] for k in tot if sub[k] >= 5}
# most common twin names
cn = collections.Counter(keys[i] for i in has); out['homonyms_300m']['top_names'] = cn.most_common(12)
# ---- 3. name + distance rules on OSM-linked ground truth: candidate Wikidata items near a place
iq = list(I.keys()); ixy = np.array([[I[q_]['lon'] * kx, I[q_]['lat'] * ky] for q_ in iq]); itree = cKDTree(ixy)
RULES = {'raw_exact': lambda a, b: a == b, 'norm_be_ru_exact': lambda a, b: norm_be_ru(a) == norm_be_ru(b),
         'norm_generic_exact': lambda a, b: bool(norm_generic(a)) and norm_generic(a) == norm_generic(b),
         'norm_sim>=0.8': lambda a, b: sim(norm_generic(a), norm_generic(b)) >= 0.8, 'norm_sim>=0.6': lambda a, b: sim(norm_generic(a), norm_generic(b)) >= 0.6}
Lr = L[L.name.notna() | L.name_be.notna() | L.name_ru.notna() | L.name_en.notna()]
res = {}
for R in (50, 100, 150, 300):
    for rn, rule in RULES.items():
        hit = amb = wrong = 0
        for r in Lr.itertuples():
            pn = names_of_place(r._asdict() if hasattr(r, '_asdict') else r)
            cand = [iq[k] for k in itree.query_ball_point([r.lon * kx, r.lat * ky], R)]
            ok = [c for c in cand if any(rule(a, b) for a in pn for b in names_of_item(c))]
            if r.wikidata in ok: hit += 1
            if len(ok) > 1: amb += 1
            if ok and r.wikidata not in ok: wrong += 1
        res[f'R{R}/{rn}'] = {'tested': len(Lr), 'true_item_found': hit, 'recall': round(hit / len(Lr), 3), 'ambiguous(>1 item)': amb, 'only_wrong_items': wrong}
out['rule_eval_on_osm_linked'] = res
# ---- 4. how many Places have a Wikidata item (not linked by tag) with same name within 150 m (the gain of matching)
gain = 0; amb = 0
for r in P[P.wikidata.isna()].itertuples():
    pn = names_of_place(r._asdict())
    if not pn: continue
    cand = [iq[k] for k in itree.query_ball_point([r.lon * kx, r.lat * ky], 150)]
    ok = [c for c in cand if any(norm_generic(a) and norm_generic(a) == norm_generic(b) for a in pn for b in names_of_item(c))]
    if ok: gain += 1
    if len(ok) > 1: amb += 1
out['untagged_places_with_same_normalised_name_item_within_150m'] = {'places': gain, 'ambiguous': amb, 'untagged': int(P.wikidata.isna().sum())}
json.dump(out, open(D + '06_matching.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False, indent=1))
