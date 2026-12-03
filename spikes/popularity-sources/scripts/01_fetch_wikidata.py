"""Fetch claims+sitelinks for the spike's Wikidata items via the public API (50 ids per call).
usage: 01_fetch_wikidata.py ITEMS_JSON OUT_JSON"""
import json, sys, time, urllib.request, urllib.parse
UA = 'PromenadeResearch/0.1 (https://github.com/menisika/Smart-Tour-Guide-and-Itinerary-Planner)'
items = json.load(open(sys.argv[1]))
qids = [x['qid'] for x in items]
KEEP = ['P31','P1435','P632','P3749','P3134','P1968','P12487','P13096','P625','P17']
out = {}
def call(params):
    url = 'https://www.wikidata.org/w/api.php?' + urllib.parse.urlencode(params)
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            ra = int(e.headers.get('Retry-After', '5')); print('HTTP', e.code, 'retry after', ra, file=sys.stderr); time.sleep(ra)
        except Exception as e:
            print('err', e, file=sys.stderr); time.sleep(5)
    raise SystemExit('failed')
for i in range(0, len(qids), 50):
    chunk = qids[i:i+50]
    d = call({'action':'wbgetentities','ids':'|'.join(chunk),'props':'claims|sitelinks|labels','languages':'en|ru|be','format':'json','maxlag':'5'})
    for q, e in d.get('entities', {}).items():
        if 'missing' in e: out[q] = {'missing': True}; continue
        claims = {}
        for p in KEEP:
            vals = []
            for c in e.get('claims', {}).get(p, []):
                dv = c['mainsnak'].get('datavalue')
                if not dv: continue
                v = dv['value']
                if isinstance(v, dict) and 'id' in v: v = v['id']
                elif isinstance(v, dict): v = json.dumps(v)
                vals.append(v)
            if vals: claims[p] = vals
        out[q] = {'claims': claims, 'sitelinks': list(e.get('sitelinks', {}).keys()),
                  'labels': {k: v['value'] for k, v in e.get('labels', {}).items()},
                  'redirect_to': e.get('redirects', {}).get('to')}
    time.sleep(1)
    if (i // 50) % 10 == 0: print(i, file=sys.stderr)
json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False)
print(len(out))
