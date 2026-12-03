"""OSMViews values at points, read from the public Cloud-Optimized GeoTIFF by HTTP range requests (no full download: the file is 632 MB > 500 MB).
Writes data/10_osmviews.json (values for every Place point and the Wikidata coordinates of the linked items)."""
import sys, json, math
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import *
from osmviews_cog import RangeFile, mercator_px
import numpy as np, tifffile, pandas as pd
URL = 'https://osmviews.brawer.ch/data/osmviews-20261129.tiff'
f = RangeFile(URL); t = tifffile.TiffFile(f); page = t.pages[0]
tw, th = page.tilewidth, page.tilelength; across = (page.imagewidth + tw - 1) // tw
cache = {}
def tile(tx, ty):
    k = (tx, ty)
    if k not in cache:
        idx = ty * across + tx; off, n = page.dataoffsets[idx], page.databytecounts[idx]
        if n == 0: cache[k] = np.zeros((th, tw), 'float32')
        else:
            f.seek(off); data = f.read(n)
            seg, _, shape = page.decode(data, idx)
            cache[k] = np.asarray(seg).reshape(th, tw)
    return cache[k]
def val(lon, lat):
    x, y = mercator_px(lon, lat, 10); ix, iy = int(x), int(y)
    return float(tile(ix // tw, iy // th)[iy % th, ix % tw])
P = places(); I = items()
res = {'places': {f'{r.osm_type}/{r.osm_id}': val(r.lon, r.lat) for r in P.itertuples()},
       'items': {x['qid']: val(x['lon'], x['lat']) for x in I if x.get('lat') is not None}}
# neighbourhood max (3x3 pixels) for the places, to see sensitivity to the 90 m pixel
def val3(lon, lat):
    x, y = mercator_px(lon, lat, 10); ix, iy = int(x), int(y)
    return max(float(tile((ix + dx) // tw, (iy + dy) // th)[(iy + dy) % th, (ix + dx) % tw]) for dx in (-1, 0, 1) for dy in (-1, 0, 1))
res['places_max3x3'] = {f'{r.osm_type}/{r.osm_id}': val3(r.lon, r.lat) for r in P.itertuples()}
res['io'] = {'requests': f.nreq, 'bytes': f.nbytes, 'tiles_decoded': len(cache), 'file_bytes': f.size,
             'date': str(page.tags.get('DateTime').value if page.tags.get('DateTime') else None), 'pixel_mercator_m': 152.8740577697754}
json.dump(res, open(D + '10_osmviews.json', 'w')); print(res['io'], len(res['places']), len(res['items']))
