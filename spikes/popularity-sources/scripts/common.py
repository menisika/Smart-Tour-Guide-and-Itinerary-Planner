import json, gzip, math, duckdb
SPIKE = '../minsk-city-data/out/'
D = 'data/'
def items(): return json.load(open(SPIKE + '04-wikidata-items.json'))
def places():
    c = duckdb.connect(SPIKE + 'minsk.duckdb', read_only=True)
    return c.sql("""select osm_type, osm_id, kind, subkind, name, name_be, name_ru, name_en, wikidata, lon, lat,
        tags['tourism']='attraction' as tour_attr, tags['heritage'] as heritage, tags['wikipedia'] as wp from place""").df()
def hav(lat1, lon1, lat2, lon2):
    R = 6371000.0; p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2-p1)/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(math.radians(lon2-lon1)/2)**2
    return 2*R*math.asin(math.sqrt(a))
