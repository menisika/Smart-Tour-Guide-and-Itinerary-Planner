"""Stream the QRank CSV.gz and keep the rows of the spike's items. usage: 02_qrank_load.py QRANK_GZ OUT_JSON"""
import sys, gzip, json
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from common import items
want = {x['qid'] for x in items()}
out = {}; n = 0; maxv = 0
with gzip.open(sys.argv[1], 'rt') as f:
    next(f)
    for line in f:
        q, v = line.rstrip().split(','); n += 1
        if q in want: out[q] = int(v)
        if n == 1: maxv = int(v)
json.dump({'rows_total': n, 'top_value': maxv, 'qrank': out}, open(sys.argv[2], 'w'))
print(n, len(out), len(want))
