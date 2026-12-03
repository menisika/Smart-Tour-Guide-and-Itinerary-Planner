"""English labels of the P31 classes used by the items (API, 50 ids per call). usage: 03_class_labels.py"""
import sys, json, time, urllib.request, urllib.parse
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import D
UA = 'PromenadeResearch/0.1 (https://github.com/menisika/Smart-Tour-Guide-and-Itinerary-Planner)'
wd = json.load(open(D + 'wd_items.json'))
cls = sorted({c for v in wd.values() for c in v.get('claims', {}).get('P31', [])})
out = {}
for i in range(0, len(cls), 50):
    url = 'https://www.wikidata.org/w/api.php?' + urllib.parse.urlencode({'action': 'wbgetentities', 'ids': '|'.join(cls[i:i+50]), 'props': 'labels', 'languages': 'en', 'format': 'json'})
    d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60))
    for q, e in d['entities'].items(): out[q] = e.get('labels', {}).get('en', {}).get('value', q)
    time.sleep(1)
json.dump(out, open(D + 'p31_labels.json', 'w'), ensure_ascii=False); print(len(cls), len(out))
