"""Identifier-like OSM tags on the spike's Places and on all features of the city. Writes data/07_osm_ids.json"""
import sys, json, re
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import *
c = duckdb.connect(SPIKE + 'minsk.duckdb', read_only=True)
KEYRE = "(?i)(google|tripadvisor|foursquare|2gis|yandex|yandex_?maps|ref:(gis|2gis|yandex|google|fsq)|fsq|gmaps)"
out = {}
for tbl, where in (('place', ''), ('feature', 'where in_city')):
    q = f"""select k, count(*) n from (select unnest(map_keys(tags)) k from {tbl} {where}) where regexp_matches(k, '{KEYRE}') group by 1 order by 2 desc"""
    out[f'{tbl}_keys_matching'] = c.sql(q).fetchall()
    out[f'{tbl}_rows'] = c.sql(f'select count(*) from {tbl} {where}').fetchall()[0][0]
# website/contact:website values pointing at the commercial sources
URLRE = "(?i)(2gis\\.|tripadvisor\\.|foursquare\\.com|maps\\.google|google\\.[a-z.]+/maps|goo\\.gl/maps|yandex\\.[a-z]+/maps|maps\\.app\\.goo\\.gl)"
q = f"""select count(*) from place where regexp_matches(coalesce(tags['website'],'')||' '||coalesce(tags['contact:website'],'')||' '||coalesce(tags['url'],''), '{URLRE}')"""
out['place_websites_pointing_at_those_sources'] = c.sql(q).fetchall()[0][0]
out['place_websites_examples'] = c.sql(f"""select name, coalesce(tags['website'],tags['contact:website'],tags['url']) from place where regexp_matches(coalesce(tags['website'],'')||' '||coalesce(tags['contact:website'],'')||' '||coalesce(tags['url'],''), '{URLRE}') limit 5""").fetchall()
out['place_with_contact_foursquare_or_tripadvisor'] = c.sql("select kind, subkind, name, tags['contact:foursquare'], tags['contact:tripadvisor'] from place where tags['contact:foursquare'] is not null or tags['contact:tripadvisor'] is not null").fetchall()
out['place_tourism_attraction'] = c.sql("select count(*), count(wikidata), count(name) from place where tags['tourism']='attraction'").fetchall()[0]
out['place_tourism_attraction_by_kind'] = c.sql("select kind, subkind, count(*) from place where tags['tourism']='attraction' group by 1,2 order by 3 desc").fetchall()
out['feature_tourism_attraction_in_city'] = c.sql("select count(*) from feature where in_city and tags['tourism']='attraction'").fetchall()[0][0]
out['place_with_heritage_tag'] = c.sql("select count(*) from place where tags['heritage'] is not null").fetchall()[0][0]
out['place_with_wikipedia_tag'] = c.sql("select count(*) from place where tags['wikipedia'] is not null").fetchall()[0][0]
out['places_total'] = c.sql("select count(*) from place").fetchall()[0][0]
json.dump(out, open(D + '07_osm_ids.json', 'w'), ensure_ascii=False, indent=1, default=str); print(json.dumps(out, ensure_ascii=False, indent=1, default=str))
