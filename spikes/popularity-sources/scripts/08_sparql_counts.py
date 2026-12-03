"""SPARQL counts (public endpoint): Wikidata-wide and Belarus-wide numbers of items per identifier property; and the P1435 values used in Belarus."""
import json, time, urllib.request, urllib.parse, sys
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import D
UA = 'PromenadeResearch/0.1 (https://github.com/menisika/Smart-Tour-Guide-and-Itinerary-Planner)'
def run(q):
    for a in range(5):
        try:
            req = urllib.request.Request('https://query.wikidata.org/sparql', data=urllib.parse.urlencode({'query': q}).encode(),
                headers={'User-Agent': UA, 'Accept': 'application/sparql-results+json'})
            return json.load(urllib.request.urlopen(req, timeout=90))['results']['bindings']
        except urllib.error.HTTPError as e:
            ra = int(e.headers.get('Retry-After', '10')); print('HTTP', e.code, ra, file=sys.stderr); time.sleep(ra)
        except Exception as e: print('err', e, file=sys.stderr); time.sleep(10)
out = {}
for p in ('P3749', 'P3134', 'P1968', 'P12487', 'P13096'):
    r = run(f'SELECT (COUNT(DISTINCT ?i) AS ?n) WHERE {{ ?i wdt:{p} ?v . ?i wdt:P17 wd:Q184 }}')
    out[f'{p}_items_in_belarus'] = int(r[0]['n']['value']); time.sleep(3)
    r = run(f'SELECT (COUNT(DISTINCT ?i) AS ?n) WHERE {{ ?i wdt:{p} ?v }}')
    out[f'{p}_items_total'] = int(r[0]['n']['value']); time.sleep(3)
r = run('SELECT ?v ?vl (COUNT(DISTINCT ?i) AS ?n) WHERE { ?i wdt:P17 wd:Q184 ; wdt:P1435 ?v . OPTIONAL { ?v rdfs:label ?vl FILTER(LANG(?vl)="en") } } GROUP BY ?v ?vl ORDER BY DESC(?n) LIMIT 15')
out['P1435_values_in_belarus'] = [(x['v']['value'].rsplit('/', 1)[1], x.get('vl', {}).get('value'), int(x['n']['value'])) for x in r]
json.dump(out, open(D + '08_sparql.json', 'w'), indent=1); print(json.dumps(out, indent=1))
