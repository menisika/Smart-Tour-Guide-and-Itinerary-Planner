# Popularity sources: measurements for Minsk

The scripts behind [research report 09](../../docs/research/09-popularity-sources.md), part D: the open base of popularity (QRank, the markers of significance, OSMviews) and the identifiers of other place services in Wikidata and OpenStreetMap, measured on 3 December 2026.

They read the outputs of the city-data spike (`../minsk-city-data/out/`, made by that spike's own commands) and write what they fetch to `data/`, which is not kept. Run them from this folder, in their numeric order, with Python 3 and `duckdb`, `pandas` and `scipy` installed:

```sh
python3 scripts/01_fetch_wikidata.py
```

Two of them download: `02_qrank_load.py` reads the QRank file (126 MB, CC0), and `10_osmviews.py` reads OSMviews by range requests (about 10 MB of a 632 MB file). Requests to Wikidata name the client in their `User-Agent`.

This is a spike: nothing in the product imports it. The product's own connectors are in `apps/api/src/modules/places/internal/popularity/`.
