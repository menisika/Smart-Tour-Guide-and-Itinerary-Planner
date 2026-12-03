"""Minimal HTTP-range reader of the OSMViews Cloud-Optimized GeoTIFF (point lookups, no full download)."""
import io, math, sys, urllib.request
import numpy as np, tifffile
UA = 'PromenadeResearch/0.1 (https://github.com/menisika/Smart-Tour-Guide-and-Itinerary-Planner)'
BLOCK = 256 * 1024
class RangeFile(io.RawIOBase):
    def __init__(self, url):
        self.url = url; self.pos = 0; self.cache = {}; self.nreq = 0; self.nbytes = 0
        req = urllib.request.Request(url, method='HEAD', headers={'User-Agent': UA})
        with urllib.request.urlopen(req) as r: self.size = int(r.headers['Content-Length'])
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos
    def _block(self, b):
        if b not in self.cache:
            s = b * BLOCK; e = min(self.size, s + BLOCK) - 1
            req = urllib.request.Request(self.url, headers={'User-Agent': UA, 'Range': f'bytes={s}-{e}'})
            with urllib.request.urlopen(req, timeout=120) as r: data = r.read()
            self.nreq += 1; self.nbytes += len(data); self.cache[b] = data
        return self.cache[b]
    def read(self, n=-1):
        if n < 0 or self.pos + n > self.size: n = self.size - self.pos
        out = []; p = self.pos; end = p + n
        while p < end:
            b = p // BLOCK; blk = self._block(b); o = p - b * BLOCK
            take = blk[o:o + (end - p)]; out.append(take); p += len(take)
        self.pos = end; return b''.join(out)
    def readinto(self, buf):
        d = self.read(len(buf)); buf[:len(d)] = d; return len(d)
def mercator_px(lon, lat, zoom, tilesize=256):
    n = tilesize * 2 ** zoom
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y
if __name__ == '__main__':
    f = RangeFile(sys.argv[1]); t = tifffile.TiffFile(f)
    print(len(t.pages), 'pages; req', f.nreq, f.nbytes)
    for i, p in enumerate(t.pages[:25]):
        print(i, p.shape, p.dtype, p.tilewidth, p.tilelength, p.compression, p.tags.get('ModelPixelScaleTag').value if 'ModelPixelScaleTag' in p.tags else None)
    print(t.pages[0].tags.get('ModelTiepointTag'), t.pages[0].tags.get('GDAL_NODATA'))
