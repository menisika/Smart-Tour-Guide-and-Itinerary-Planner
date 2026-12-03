# Open base of popularity and the identifier crosswalk: measurements for Minsk

Measured on 3 December 2026. Data: QRank version 2026-12-01, OSMViews version 2026-11-29, Wikidata read live on 3 December 2026, and the spike's files in `spikes/minsk-city-data/out/` (OpenStreetMap extract of 22 November 2026). The repository was read only. The scripts are in [`spikes/popularity-sources/scripts/`](../../../spikes/popularity-sources/scripts/) and are run from `spikes/popularity-sources/`; their intermediate data went to `data/` there and are not kept.

**Sets used.** "Items" are the 2 808 Wikidata items of `04-wikidata-items.json` (2 515 of them inside the city, 39 without coordinates). "Places" are the 7 656 routable Places of the `place` table of `minsk.duckdb`. A Place is *linked* to an item when its OpenStreetMap `wikidata` tag names an item of the set (692 Places) or when the spike's medium-setting position-and-name match (`11-matches.json`) proposed it (90 more Places that have no tag; precision of those matches not re-verified here). That gives 782 linked Places, 629 of them with a QRank. When several items are linked to a Place, the one with the largest QRank is used.

## Summary

| # | Question | Result |
|---|---|---|
| 1 | QRank: what it is | Plain sum of page views of all Wikimedia pages about an item over the last 52 complete ISO weeks; daily build; CC0 1.0. File 125.9 MB, 34 290 997 items, top value 4 947 906 321 (Q5296). Whether automated traffic is excluded: not verified. |
| 1 | Coverage | 1 990 of 2 808 items (70.9 %); 1 778 of 2 515 in-city (70.7 %). Of the 818 without QRank, 813 have no Wikipedia sitelink. 629 of 782 linked Places (80.4 %), but only 8.2 % of all 7 656 Places. |
| 1 | Distribution | median 129 views a year, p75 1 054, p90 4 201, p99 33 112, max 1 275 614 (Minsk). |
| 1 | Top 100 | 35 are places a visitor would go to; 53 are not places at all (37 organisations, 6 events, 4 administrative units, 3 settlements, 2 prisons, 1 play); 10 are transit; 2 ambiguous. |
| 1 | Does a filter by OSM kind remove them? | Partly. "Linked to any routable Place" removes 46 of 65. "Linked to a Place of a visitor kind (not `notable_building`)" removes 64 of 65 but also drops 18 of the 35 visitor Places. Adding "or heritage" keeps 23 of 35 and 6 of 65 non-visitors. |
| 2 | Heritage in Wikidata | P1435 on 777 of 2 808 items (742 in-city); all 777 carry the one value Q2079150 "Cultural heritage of Belarus". **Wikidata holds no heritage category.** The category (regional 289, national 129, international 47, none 264, intangible 1 of 730 matched) comes from the state register, from the spike's cached copy, joined by the state code P632 (774 items). |
| 2 | Wikivoyage | 1 item (Minsk itself) has a Wikivoyage sitelink. Listings inside the Minsk articles matter more: 113 (ru) and 96 (en) listings, 54 and 26 of them match candidate Places (spike). |
| 2 | Wikipedia sitelinks | 0: 931 items, 1: 830, 2-4: 701, 5-9: 258, 10-19: 62, 20+: 26. Median 1, mean 2.14, max 200. |
| 2 | `tourism=attraction` | 220 routable Places of 7 656 (206 named, 57 linked to Wikidata). |
| 3 | Identifiers in Wikidata (2 808 items) | Google Maps P3749: 9; Tripadvisor P3134: 4; Foursquare P1968: 0; 2GIS place-ID P12487: 0; Yandex Maps organisation ID P13096: 0. Seven linked Places have one. |
| 3 | Identifiers in OSM tags | None of the five as a tag. One Place has `contact:foursquare` and one `contact:tripadvisor`, both URLs. 0 websites point at these services. |
| 4 | OSMViews | Per-pixel density of map-tile views (ln of weekly views per km2), pixel about 90 m on the ground at Minsk, CC0, rebuilt weekly. The file is 632 MB, so it was **not downloaded**; values were read by HTTP range requests (9.8 MB). Every Place has a value (7 656 of 7 656). Spearman with QRank on 100 random linked Places with QRank: **-0.016** (bootstrap 95 % interval -0.19 to 0.18); on all 629: -0.099. |
| 5 | QRank vs Wikipedia sitelinks | Spearman **0.926** (629 linked Places with QRank). |
| 5 | QRank vs heritage | Heritage flag: **-0.133**; category ordinal: -0.028 (all 629). Among 319 heritage Places, QRank vs category: **0.354**. Without `notable_building`: flag 0.413, ordinal 0.398 (n=276). |
| 6 | Point to Wikidata coordinates | Median 7.6 m, p90 80.9 m, p95 177.2 m, p99 851.7 m (661 pairs); 92.0 % within 100 m. Parks: median 33 m, p90 362 m. |
| 6 | Same name within 300 m | 793 of 6 235 named Places (12.7 %) raw; 811 (13.0 %) after normalising be/ru. 31.8 % of named artworks, 6.4 % of cafés. |
| 6 | Name-plus-distance rule | On 432 named, tag-linked Places the true item is found 42.4 % of the time by exact match of normalised names within 100 m and 56.0 % with similarity at least 0.8 (19 ambiguous); names, not distance, limit recall. |

## 1. QRank

### What it measures (from its own documentation)

| Property | Value | Source |
|---|---|---|
| What the number is | `pageviews_52w`: the plain sum of page views of every Wikimedia page about the item, over all wikis; items without page views are left out; ordered descending, ties by item ID | [design document](https://github.com/brawer/wikidata-qrank/blob/main/doc/design.md), stage 4 |
| Window | The 52 most recent complete ISO weeks | design document, stage 1 |
| Projects | Wikipedia, Wikivoyage, Wikibooks, Wikispecies, Wikiquote and others: page signals are read for "roughly a thousand Wikimedia wikis" | [README](https://github.com/brawer/wikidata-qrank), design document |
| Input | Daily "Pageview complete" files of Wikimedia, summed per wiki and page ID | design document |
| Schedule | `qrank-builder` runs as a daily scheduled job; weekly pageviews are rebuilt when a new week appears, page signals when a wiki gets a new dump; "it is not a problem if the ranking is a few days stale". File served on 3 December 2026: version 2026-12-01 (`Last-Modified: Tue, 01 Dec 2026`). The 3 most recent versions are kept | design document, [downloads page](https://github.com/brawer/wikidata-qrank/blob/main/doc/downloads.md), HTTP header |
| Licence | Data CC0 1.0; code MIT | README, `datapackage.json` |
| Size | 125 856 374 bytes gzip, 34 290 997 rows (my count), columns `Entity,QRank`; row 1 is Q5296 with 4 947 906 321 | own download |
| Not verified | Whether spider and automated traffic is filtered out of the views (the design document does not say). The sitelink-based "signal smearing" and PageRank are listed as future work, not in the data | |

QRank's builder also looks up each item's coordinates in OSMViews and publishes the result as the column `osmviews_score` of a separate `item_signals.parquet`, next to `sitelink_count` (design document, stage 3). That file was not downloaded (rule: two downloads only), so it is the one place where both signals could be had in a single file: not verified.

### Coverage and distribution

Script: `scripts/02_qrank_load.py` (streams the gzip and keeps the spike's items), `scripts/04_analysis.py`, `scripts/09_markers_agreement.py`.

| Set | Items | With QRank | Share |
|---|---:|---:|---:|
| All spike items | 2 808 | 1 990 | 70.9 % |
| Inside the city | 2 515 | 1 778 | 70.7 % |
| Linked Places | 782 | 629 | 80.4 % |
| All routable Places | 7 656 | 629 | 8.2 % |
| Sight Places | 3 668 | 550 | 15.0 % |

The earlier measurement (1 498 of 2 032 objects) used another set, so the figures are not comparable.

Items without QRank: 818, of which 813 have no Wikipedia sitelink and 5 have one. Of the 931 items without a Wikipedia sitelink, 118 still have views (other projects).

| Views in 52 weeks | min | p10 | p25 | median | p75 | p90 | p99 | max | mean |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 990 items | 1 | 21 | 41 | 129 | 1 054 | 4 201 | 33 112 | 1 275 614 | 2 571 |
| 1 778 in-city | 1 | 20 | 38 | 122 | 1 061 | 4 259 | 33 209 | 1 275 614 | 2 661 |

Median QRank by number of Wikipedia sitelinks (all items): 0 sitelinks 9; 1: 45; 2-4: 559; 5-9: 2 273; 10-19: 9 537; 20+: 38 127.

### Top 30 (all items, unfiltered)

Wikidata classes are the first two P31 values. "Kind" is the OSM kind (subkind) of the Place linked to the item; "no Place" means no routable Place is linked. The last column is my judgement (see below).

| # | Item | QRank | Wikidata class (P31) | OSM kind of the linked Place | My label |
|---:|---|---:|---|---|---|
| 1 | Minsk (Q2280) | 1,275,614 | administrative territorial entity of Belarus, first-level administrative division | no Place | administrative unit |
| 2 | Minsk Metro (Q232164) | 133,541 | rapid transit | no Place | transit |
| 3 | Belarusian Telegraph Agency (Q815066) | 98,941 | news agency | notable_building | organisation |
| 4 | Minsk National Airport (Q777855) | 92,295 | international airport, commercial traffic aerodrome | no Place | transit |
| 5 | Maly Trostenets (Q316109) | 75,752 | extermination camp, Nazi concentration camp | no Place | visitor Place |
| 6 | Nyamiha disaster (Q2634583) | 72,442 | stampede, disaster | no Place | event |
| 7 | 2011 Minsk Metro bombing (Q383549) | 67,255 | terrorist attack, bomb attack | no Place | event |
| 8 | Junior Eurovision Song Contest 2018 (Q27892130) | 66,312 | Junior Eurovision Song Contest edition | no Place | event |
| 9 | Belarusian Railway (Q76987) | 53,719 | state-owned enterprise, railway company | notable_building | organisation |
| 10 | Belarusian State University (Q2418908) | 50,940 | public university | notable_building | organisation |
| 11 | Pischalauski Castle (Q2567982) | 50,046 | castle | attraction, historic_other | visitor Place |
| 12 | National Library of Belarus (Q971450) | 46,348 | national library, cultural institution | notable_building | visitor Place |
| 13 | Kurapaty (Q9708) | 44,077 | cemetery, place of mass murder | memorial | visitor Place |
| 14 | Dinamo Stadium (Q1130487) | 43,858 | stadium | no Place | visitor Place |
| 15 | Minsk-Arena (Q863096) | 40,410 | arena | notable_building | visitor Place |
| 16 | Belarusian Orthodox Church (Q598783) | 38,499 | Eastern Orthodox exarchate, national Church | no Place | organisation |
| 17 | Belarusfilm (Q2621941) | 37,754 | film studio, enterprise | notable_building | organisation |
| 18 | Minsk Ghetto (Q153336) | 37,468 | ghetto in Nazi-occupied Europe, Jewish ghetto | memorial | visitor Place |
| 19 | Church of Saints Simon and Helena (Q1742825) | 35,652 | Catholic church building | place_of_worship | visitor Place |
| 20 | Internal Troops of Belarus (Q96839130) | 33,831 | military unit, gendarmerie | no Place | organisation |
| 21 | Junior Eurovision Song Contest 2010 (Q202912) | 33,023 | Junior Eurovision Song Contest edition | no Place | event |
| 22 | Minsk Governorate (Q593230) | 32,793 | governorate, governorate of the Russian Empire | no Place | administrative unit |
| 23 | 120th Guards Mechanised Brigade (Q281310) | 31,273 | mechanized infantry brigade | no Place | organisation |
| 24 | Ministry of Defence of the Republic of Belarus (Q2576529) | 28,616 | defence ministry | notable_building | organisation |
| 25 | Main Directorate for Combating Organized Crime and Corruption (Q101576667) | 28,584 | public authority | no Place | organisation |
| 26 | Svislach River (Q875547) | 27,158 | river | no Place | visitor Place |
| 27 | Belkommunmash (Q815665) | 26,718 | business, enterprise | no Place | organisation |
| 28 | National Football Stadium (Q65125208) | 26,367 | association football venue | no Place | visitor Place |
| 29 | Independence Palace, Minsk (Q13668666) | 23,780 | official residence | notable_building | visitor Place |
| 30 | death of Andrei Zeltser (Q108775316) | 23,621 | death, shootout | no Place | event |

The top 30 contains 11 items judged visitor Places and 19 that are not; a Place-level top 30 (distinct Places; 34 items are each linked from several Places) is topped by the Belarusian Telegraph Agency, Belarusian Railway and the Belarusian State University, all `notable_building`.

### The top 100: how many are not places a visitor would go to

I labelled the 100 highest items by hand from their class and name (`scripts/labels_top100.py`; this is judgement, not a measurement, and borderline cases are marked). Result:

| Label | Count |
|---|---:|
| Visitor Place (castle, church, theatre, museum, stadium, square, cemetery, memorial, park-like) | 35 |
| Organisation, institution or company (ministries 5, universities and academies 11 plus the Academy of Sciences, state bodies, military units, companies, a brand, a church body) | 37 |
| Event or incident (2 Junior Eurovision, 2 bombings, a stampede, a shooting) | 6 |
| Administrative unit (the city, the district, the governorate, the voivodeship) | 4 |
| Settlement or microdistrict | 3 |
| Prison | 2 |
| Literary work | 1 |
| Transit (metro system, 6 metro stations, 2 airports, a railway station) | 10 |
| Ambiguous (a street; a residential and shopping district) | 2 |

So **35 of the top 100 are visitor places, 53 are definitely not places a visitor would go to, and 12 more are transit or ambiguous.** The 53 plus 12 are:

| # | Item | QRank | Why it is not a visitor Place |
|---:|---|---:|---|
| 1 | Minsk (Q2280) | 1,275,614 | administrative unit |
| 2 | Minsk Metro (Q232164) | 133,541 | transit |
| 3 | Belarusian Telegraph Agency (Q815066) | 98,941 | organisation |
| 4 | Minsk National Airport (Q777855) | 92,295 | transit |
| 6 | Nyamiha disaster (Q2634583) | 72,442 | event |
| 7 | 2011 Minsk Metro bombing (Q383549) | 67,255 | event |
| 8 | Junior Eurovision Song Contest 2018 (Q27892130) | 66,312 | event |
| 9 | Belarusian Railway (Q76987) | 53,719 | organisation |
| 10 | Belarusian State University (Q2418908) | 50,940 | organisation |
| 16 | Belarusian Orthodox Church (Q598783) | 38,499 | organisation |
| 17 | Belarusfilm (Q2621941) | 37,754 | organisation |
| 20 | Internal Troops of Belarus (Q96839130) | 33,831 | organisation |
| 21 | Junior Eurovision Song Contest 2010 (Q202912) | 33,023 | event |
| 22 | Minsk Governorate (Q593230) | 32,793 | administrative unit |
| 23 | 120th Guards Mechanised Brigade (Q281310) | 31,273 | organisation |
| 24 | Ministry of Defence of the Republic of Belarus (Q2576529) | 28,616 | organisation |
| 25 | Main Directorate for Combating Organized Crime and Corruption (Q101576667) | 28,584 | organisation |
| 27 | Belkommunmash (Q815665) | 26,718 | organisation |
| 30 | death of Andrei Zeltser (Q108775316) | 23,621 | event |
| 31 | National Academy of Sciences of Belarus (Q1967977) | 23,492 | organisation |
| 34 | Niezaliežnasci Avenue (Q2384518) | 21,000 | ambiguous |
| 35 | National Security Academy of the Republic of Belarus (Q42415980) | 20,074 | organisation |
| 36 | Belarusian National Technical University (Q815268) | 20,066 | organisation |
| 40 | Minsk Pasažyrski railway station (Q801196) | 18,720 | transit |
| 44 | Minsk District (Q1636191) | 16,787 | administrative unit |
| 45 | Kopišča (Q6501893) | 16,780 | settlement |
| 46 | State Border Committee of the Republic of Belarus (Q4146916) | 16,303 | organisation |
| 47 | Military Academy of Belarus (Q2580954) | 15,435 | organisation |
| 48 | Union of Poles in Belarus (Q1005242) | 15,205 | organisation |
| 49 | Belarusian State University of Foreign Languages (Q2992066) | 15,141 | organisation |
| 52 | Great Stone Industrial Park (Q4222421) | 14,350 | organisation |
| 54 | Administration of the President of the Republic of Belarus (Q3918977) | 14,224 | organisation |
| 55 | Belarus High Technologies Park (Q1967862) | 14,037 | organisation |
| 57 | Minsk-World (Q4295176) | 13,551 | ambiguous |
| 58 | Evroopt (Q108489016) | 13,494 | organisation |
| 59 | Minsk-1 Airport (Q1373238) | 13,208 | transit |
| 60 | Kastrychnitskaya (Q2625749) | 13,049 | transit |
| 61 | Beltelecom (Q4082979) | 12,808 | organisation |
| 62 | Ministry of Culture of the Republic of Belarus (Q11775449) | 12,738 | organisation |
| 63 | Belarusian State Medical University (Q2510885) | 12,700 | organisation |
| 65 | Maxim Tank Belarusian State Pedagogical University (Q2027201) | 12,568 | organisation |
| 66 | Okrestina (Q98590356) | 12,420 | prison |
| 70 | Переспа (Q27156738) | 11,667 | transit |
| 71 | Ministry of Foreign Affairs of the Republic of Belarus (Q2047848) | 11,659 | organisation |
| 72 | Minsk Voivodeship (Q782119) | 11,354 | administrative unit |
| 73 | Academy of Public Administration (Q2005698) | 11,139 | organisation |
| 74 | Парк Дружбы Народов (станция метро) (Q27156764) | 11,047 | transit |
| 75 | 2008 Minsk bombing (Q4110397) | 10,987 | event |
| 76 | Ministry of Emergency Situations of the Republic of Belarus (Q3315400) | 10,868 | organisation |
| 77 | International University MITSO (Q4288587) | 10,834 | organisation |
| 80 | Supreme Court of Belarus (Q3001108) | 10,450 | organisation |
| 82 | Nyamiha (Q2393960) | 10,003 | transit |
| 83 | Kalodziščy (Q4228181) | 10,003 | settlement |
| 84 | Ministry of Public Health of the Republic of Belarus (Q3919266) | 9,643 | organisation |
| 86 | Ploshcha Lyenina (Q2368186) | 9,497 | transit |
| 88 | Belarusian State Technological University (Q4082750) | 9,343 | organisation |
| 90 | Amierykanka (Q6538813) | 8,981 | prison |
| 91 | Sokał (Q4426975) | 8,902 | settlement |
| 92 | Embassy of Ukraine, Minsk (Q3917804) | 8,819 | organisation |
| 95 | Jubiliejnaja Plošča (Q4365831) | 8,682 | transit |
| 96 | Ministry of the Interior Academy of the Republic of Belarus (Q4059211) | 8,600 | organisation |
| 97 | Belposhta (Q2662336) | 8,594 | organisation |
| 98 | Prosecutor General's Office of the Republic of Belarus (Q6482716) | 8,577 | organisation |
| 99 | Paulinka (play) (Q6510965) | 8,574 | literary work |
| 100 | State Control Committee of the Republic of Belarus (Q6497506) | 8,472 | organisation |

### Does a filter by the OSM kind of the matched Place remove them?

Script: `scripts/05_filters.py`. Each filter is applied to the labelled top 100.

| Filter on the top 100 | Kept | Visitor Places kept (of 35) | Non-visitor kept (of 65) |
|---|---:|---:|---:|
| F0 no filter | 100 | 35 | 65 |
| F1 linked to any routable Place | 42 | 23 | 19 |
| F2 linked Place of a visitor kind (not notable_building / artwork / plaque / venue) | 18 | 17 | 1 |
| F3 = F2 or heritage (P1435) | 29 | 23 | 6 |
| F4 linked Place is any sight/nature kind incl. notable_building | 42 | 23 | 19 |

Findings.

- The link to a Place does most of the work: 58 of the top 100 are linked to no routable Place (organisations located in a building that is not a candidate Place, events, areas, metro stations) and drop out by themselves. F1 removes 46 of the 65 non-visitors and loses 12 visitor items (Maly Trostenets, Dinamo Stadium, Eastern Cemetery, Trajeckaje pradmiescie and others), which are simply absent from the base of Places.
- The kind filter alone is not enough and costs recall. The spike's `notable_building` kind is "a building with a `wikidata` or `heritage` tag", and that is where ministries, universities, companies and a prison sit: of the 42 linked items, 16 are organisations. Excluding `notable_building` (F2) removes 64 of 65 non-visitors but also 18 of the 35 visitor Places (National Library, Minsk-Arena, Independence Palace, Government House, Sports Palace and others), because many real sights are tagged as buildings.
- "Visitor kind or heritage" (F3) is a compromise: 23 of 35 visitor Places kept, 6 non-visitors left (three organisations housed in heritage buildings, two transit, one play).
- A filter by the item's Wikidata class (P31 label keywords such as university, ministry, enterprise, agency, event, village; `scripts/05b_class_filter.py`) kept 30 of 35 visitor Places and 3 of 65 non-visitors; combined with "linked or heritage", 25 and 1. **This keyword list was written after seeing the top 100, so it is optimistic**; its misses are keyword accidents (the word "association" removes "association football venue"; "organization" removes a theatre). It needs a class list built independently and tested on a fresh sample. Not verified on other cities.
- Within Places, QRank rank is also distorted by shared links: 34 items are each linked from more than one Place, so one organisation can occupy several rows.

## 2. Significance markers

Scripts: `scripts/01_fetch_wikidata.py` (API `wbgetentities`, 50 ids a call, 57 calls, User-Agent as required), `scripts/08_sparql_counts.py` (SPARQL), `scripts/07_osm_ids.py`, `scripts/09_markers_agreement.py`, `scripts/12_coverage_extra.py`.

### Heritage

- **Property.** P1435 "heritage designation" is the property carrying the designation; P632 "cultural properties of Belarus reference number" is the state register code. Both were read from the entity pages.
- **Values.** Of 2 808 items, **777 have P1435 (742 in-city), and every one has the same value, Q2079150 "Cultural heritage of Belarus"**. 774 items have P632 (739 in-city). Across all of Wikidata for Belarus (SPARQL, `P17 = Belarus`), P1435 values are: Q2079150 on 8 190 items, World Heritage Site 20, part of a World Heritage Site 7, tentative World Heritage Site 6, Ramsar site 4, botanical natural monument 3, a few single items. **Wikidata has no regional/national/international category for Belarusian heritage.**
- **Category from the register.** The spike cached the state register's pages (`data/web-cache/heritage.gov.by`, 36 pages for Minsk, with a `Category` per object). Joined by P632: 730 of the 774 codes are found (the 44 missing are 10 in the city and 34 outside it, where the cache has no pages).

| Category (register) | Items with P632 | Of them in-city |
|---|---:|---:|
| regional significance | 289 | 288 |
| none ("без катэгорыі") | 264 | 264 |
| national significance | 129 | 129 |
| international significance | 47 | 47 |
| intangible, type A | 1 | 1 |
| code not found in the cache | 44 | 10 |

  The register's own list has no "world heritage list" object among these items (one exists in the cache, but it is not linked to an item of the set). So the category exists, but only in the register, whose pages state no terms of reuse (report 07, section 4); keeping it is a question for the owner.

- **Heritage on Places.** 352 of the 782 linked Places have heritage through Wikidata; 522 of 7 656 Places have heritage through either Wikidata or the OpenStreetMap `heritage` tag (299 Places carry the tag). Of the Places with a heritage marker 184 have no QRank at all.

### Wikivoyage

- Items with a Wikivoyage sitelink: **1 of 2 808**, and it is Minsk itself (18 language editions). No linked Place has one. A sitelink is therefore useless as a Place marker in Minsk.
- Listings in the articles are the usable source (spike, `14-wikivoyage.json`): the Russian article has 113 listings (15 "see", 11 "do"), the English 96 (22 "see", 12 "do"). Candidate Places matched: Russian 54 (19 by Wikidata id, 35 by position and name), English 26 (17 and 9). 13 of 15 Russian and 13 of 22 English "see" listings match a candidate Place.

### Wikipedia language editions

Counted as sitelinks to Wikipedia wikis (dbnames ending in `wiki`, excluding Commons, Wikidata, Species, Meta and similar).

| Wikipedia sitelinks | All 2 808 | In-city 2 515 |
|---|---:|---:|
| 0 | 931 | 849 |
| 1 | 830 | 782 |
| 2-4 | 701 | 647 |
| 5-9 | 258 | 161 |
| 10-19 | 62 | 52 |
| 20+ | 26 | 24 |
| median / mean / max | 1 / 2.14 / 200 | 1 / 2.01 / 200 |

### OpenStreetMap `tourism=attraction`

**220 of 7 656 routable Places** (206 with a name, 57 with a `wikidata` tag), the same 220 as in all of the city's features. By subkind: 206 `attraction`, 9 places of worship, 2 theatres, 1 each of fountain, monument and memorial. 162 of them have no QRank.

### What the markers add to QRank, by Place kind

| Kind | Places | Linked to an item | With QRank | Heritage (Wikidata or OSM tag) | `tourism=attraction` | Any of QRank, heritage, attraction |
|---|---:|---:|---:|---:|---:|---:|
| sight | 3 668 | 665 | 550 | 497 | 220 | 883 |
| nature | 383 | 84 | 62 | 5 | 0 | 62 |
| plaque | 890 | 17 | 7 | 12 | 0 | 15 |
| venue | 2 688 | 15 | 10 | 8 | 0 | 11 |
| market | 27 | 1 | 0 | 0 | 0 | 0 |
| all | 7 656 | 782 | 629 | 522 | 220 | 971 |

Of 3 668 sights, 24.1 % carry at least one open signal; of 7 656 Places 12.7 %. Venues are essentially invisible to the open base (11 of 2 688), which is where the commercial sources are needed. 342 Places have a heritage or attraction marker but no QRank.

## 3. Identifier crosswalk

Properties found by searching Wikidata (`wbsearchentities` and entity pages): P3749 Google Maps Customer ID; P3134 Tripadvisor ID; P1968 Foursquare City Guide venue ID; **P12487 2GIS place-ID** (P12488 is a 2GIS route-ID); **P13096 Yandex Maps organization ID**.

| Property | Spike items with it (of 2 808) | Wikidata, items in Belarus | Wikidata, all items |
|---|---:|---:|---:|
| P3749 Google Maps Customer ID | 9 (8 in-city) | 49 | 67 451 |
| P3134 Tripadvisor ID | 4 | 12 | 34 338 |
| P1968 Foursquare venue ID | 0 | 1 | 7 244 |
| P12487 2GIS place-ID | 0 | 0 | 218 |
| P13096 Yandex Maps organisation ID | 0 | 1 | 182 |

Twelve items have at least one: Belarusian State University, Minsk Zoo, Minsk National Airport, Belarusian State Philharmonic, Belkommunmash, Aviation Museum, DoubleTree by Hilton Minsk, Minsk Cathedral Mosque, Belarusian State Academy of Music, Malino hackerspace, Mlyn Ruzh restaurant, and Minsk itself. Seven linked Places carry one through these items. **Wikidata is not a crosswalk to the commercial sources for Minsk.** (The Belarus-wide counts are from SPARQL on `P17 = Q184`; items without a country statement are not counted.)

OpenStreetMap tags (`scripts/07_osm_ids.py`), on the 7 656 Places and on all 405 136 in-city features: keys matching google, tripadvisor, foursquare, 2gis, yandex: on Places `contact:foursquare` 1, `contact:tripadvisor` 1, `payment:google_pay` 2 (a payment method, not an identifier). On all features `contact:tripadvisor` 15, `contact:foursquare` 1, `app:google` 1. No `ref:2gis`, Yandex or Google place identifier exists. The two Place values are URLs that contain the service's own id: a café (Foursquare venue URL `.../4e70efbd...`) and the Minsk Planetarium (Tripadvisor URL with `d12293466`). Zero of the Places' `website`, `contact:website` or `url` values point at 2GIS, Tripadvisor, Foursquare, Google Maps or Yandex Maps.

## 4. OSMViews

### What it is (from its documentation)

| Property | Value | Source |
|---|---|---|
| Measures | How often a location is viewed on OpenStreetMap-based maps, from OSM's public map-tile access logs; averaged over a trailing 52-week window | [project README](https://github.com/brawer/osmviews), [downloads page](https://github.com/brawer/osmviews/blob/main/docs/downloads.md) |
| Form | Cloud-Optimized GeoTIFF, EPSG:3857, zoom 0-18, 262 144 pixels across at the finest level (pixel 152.87 m in projected units, about 90 m on the ground at Minsk's latitude), float32; each pixel is `ln(1 + weekly user views per km2)`; rebuilt weekly | downloads page and the file's own tags |
| Licence | Data CC0 1.0; code MIT | `datapackage.json` |
| Size | 632 092 684 bytes (version 2026-11-29). **Over the 500 MB limit, so not downloaded.** | HTTP `Content-Length` |
| Known gap | Since June 2026 OSM publishes tile logs for only 2-5 days a week; counts for those weeks are scaled up | downloads page |
| How a value for a point is obtained | Convert the point to Web Mercator and read the pixel (libraries `osmviews` for Python, Rust and Go do `rank(lon, lat)`, returning 0.0 to 1.0; the Python client reads a local copy and downloads nothing). The public file also allows HTTP range requests, which the project's own map uses. There is no per-point web service. | README of `osmviews-py`, `osmviews-app` |

### How I read values

Script: `scripts/osmviews_cog.py` (a small reader of the public file by HTTP range requests, using `tifffile`) and `scripts/10_osmviews.py`. For all 7 656 Places and for the items' Wikidata coordinates, 38 range requests transferred 9.76 MB (the tile index, 9 MB, and 6 tiles of 256 x 256 pixels). Sanity check against the examples of the client's README: Shibuya 13.46, Zurich-Altstetten 11.56, Ushuaia 10.57, Sahara 0.22, which keep the README's order (Shibuya, Altstetten, Ushuaia, Sahara); Minsk centre 13.48.

### Coverage and correlation with QRank

Script: `scripts/11_osmviews_corr.py`.

| Measure | Result |
|---|---|
| Places with a value above zero | 7 656 of 7 656 (minimum of ln-density 7.78, median 11.70, p99 12.71, maximum 13.48) |
| Distinct values among Places | 3 776 of 7 656 (several neighbouring Places share a pixel) |
| Sample | 100 linked Places with QRank, drawn at random (seed 20261203) |
| Spearman, QRank vs OSMViews at the Place point, n=100 | **-0.016** (p=0.87); bootstrap 95 % interval -0.191 to 0.183 |
| Same, maximum over the 3 x 3 pixels around the point | -0.014 |
| Same, at the item's Wikidata coordinates (97 of the 100 have them) | -0.029 |
| All 629 linked Places with QRank | -0.099 (p=0.013); at Wikidata coordinates (594) -0.058 |
| OSMViews vs closeness to the city centre (629) | 0.825 |
| QRank vs closeness to the centre (629) | -0.112 |

OSMViews is a smooth density of where map users look: every Place in the city has a value, the value tracks distance to the centre (0.825), and it carries essentially no information about which of two neighbouring Places is better known. It does not rank Places against each other the way QRank does. It is not a substitute for QRank; at best a location prior (how busy the surroundings are), which is also the weakness: at a 90 m pixel a café and the cathedral beside it get the same value.

## 5. Agreement of QRank with the other markers

Unit: a routable Place linked to an item (629 with QRank). Ties are many (sitelinks, flags); Spearman is computed with average ranks.

| Pair | n | Spearman rho |
|---|---:|---:|
| QRank vs Wikipedia sitelinks | 629 | **0.926** |
| QRank vs all sitelinks | 629 | 0.883 |
| Same, Places linked by the OSM tag only | 569 | 0.926 |
| Same on items (not Places) | 1 990 | 0.852 |
| QRank vs heritage flag (P1435 or P632) | 629 | **-0.133** (p=0.0008) |
| QRank vs heritage category ordinal (0 none in Wikidata, 1 register "no category", 2 regional, 3 national, 4 international) | 629 | -0.028 (p=0.49) |
| QRank vs heritage category, heritage Places only | 319 | **0.354** |
| Wikipedia sitelinks vs heritage category, heritage Places only | 319 | 0.322 |
| QRank vs `tourism=attraction` | 629 | 0.240 |
| QRank vs heritage flag, excluding `notable_building` | 276 | 0.413 |
| QRank vs category ordinal, excluding `notable_building` | 276 | 0.398 |
| QRank vs heritage flag, `notable_building` only | 353 | -0.466 |
| QRank vs Wikivoyage sitelink | 629 | not defined (no linked Place has one) |

Median QRank of heritage Places by category: none 54, regional 96, national 1 385, international 511 (n = 137, 86, 79, 17).

Reading. (1) The number of Wikipedia editions and QRank are nearly the same signal here (0.926): the sitelink count adds almost no information once QRank exists, though it exists for items with no recorded views and costs nothing to get. (2) Heritage is not a popularity signal across the board; it is negative among `notable_building` Places because the non-heritage buildings with a Wikidata item are the organisations that draw page views (ministries, universities). Among heritage Places the category agrees moderately with QRank (0.354), and the national category has the highest median QRank. International is lower than national in this small group (17 Places; heritage with international value includes less-visited archaeological and movable objects: not verified). (3) A composite should not simply add the heritage flag to QRank: the flag lifts places that QRank ranks low and, taken over buildings, goes against it. It adds what QRank misses: 184 heritage Places and 162 `tourism=attraction` Places have no QRank.

## 6. Matching advice for commercial sources

Scripts: `scripts/06_matching.py`, `scripts/13_small_facts.py`. The project's matching rule is in ADR-0030, point 7: explicit links first and only when plausible (the class of the linked item must fit the kind of the Place); then position and name, accepted automatically above a strict threshold set on a labelled sample; what falls between two thresholds goes to the Curator's queue (only in areas opened to a Curator); elsewhere it stays an unmatched record. The spike's settings (`11-wikidata-match.ts`) were: strict, name similarity 0.85 within 50 m, or an address within 50 m; medium, 0.7 within 100 m or 0.85 within 150 m; loose, 0.5 within 150 m or "inside the only building".

### Distance between a Place's point and its Wikidata coordinates

661 Places whose OSM `wikidata` tag names an item that has coordinates (49 of the 710 tagged Places name an item outside the set or without coordinates). The OSM link is taken as the truth; note that Wikidata coordinates are often copied from OpenStreetMap, so these offsets may be smaller than the offsets to an independent commercial source.

| Percentile | 5 | 25 | 50 | 75 | 90 | 95 | 99 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Distance, metres | 0.6 | 3.1 | 7.6 | 24.8 | 80.9 | 177.2 | 851.7 |

Within 50 m: 560 (84.7 %); within 100 m: 608 (92.0 %); within 150 m: 621 (93.9 %); within 300 m: 633 (95.8 %); beyond 1 km: 3. By kind (n at least 10): notable building 377 pairs, median 6.2 m, p90 55 m; place of worship 3.3 m and 19 m; museum 7.6 m and 31 m; theatre 17.9 m and 38 m; memorial 3.7 m and 17 m; attraction 8.9 m and 798 m; **park 33.1 m and 362 m** (areas: the point is a centre, not an entrance). The spike's automatic matches are close by construction (strict: 85 Places, median 0.2 m, p95 38.7 m; medium: 135, median 5.4 m, p95 66.8 m).

Distances between a Place and a commercial source's own point (Google, 2GIS, Foursquare, Tripadvisor): not measured, because no commercial data may be fetched; expect them to be larger than the figures above.

### Places that share a name within 300 m

| Name comparison | Places with a same-named neighbour within 300 m | Share of 6 235 named Places | Pairs |
|---|---:|---:|---:|
| exact name tag | 793 | 12.7 % | 851 |
| after be/ru normalisation | 809 | 13.0 % | 871 |
| after also dropping generic words (street, park, museum, café, ...) | 811 | 13.0 % | 872 |

By kind (normalised): sights 521, venues 146, plaques 136, nature 6. By subkind: artworks 464 of 1 460 named (31.8 %: murals "Пейзаж", "Пейзаж з ракой"), memorial plaques 136 of 869 (15.6 %), cafés 84 of 1 322 (6.4 %, chains), fast food 43 of 682 (6.3 %), museums 6 of 74, notable buildings 7 of 224. Most repeated names: "горад" 39, "пейзаж з ракой" 27, "мингаз" 26, "будынак XIX ст" 24, "Cofix" 22, "Varka" 14. Real sights (museums, theatres, churches, parks) almost never have a twin, so ambiguity is a problem for chains, murals and plaques, not for the Places a Route is built around.

### What a name-plus-distance rule achieves, and what it needs

Test: the 432 named Places whose OSM tag links a Wikidata item (ground truth, itself not verified), against all Wikidata items within a radius whose name passes the rule; a Place's names are `name`, `name:be`, `name:ru`, `name:en`; an item's are its be, ru and en labels and article titles.

| Radius | Rule | Tested | True item found | Recall | More than one item passes | Only wrong items pass |
|---:|---|---:|---:|---:|---:|---:|
| 50 m | raw_exact | 432 | 151 | 35.0% | 1 | 7 |
| 50 m | norm_be_ru_exact | 432 | 161 | 37.3% | 1 | 7 |
| 50 m | norm_generic_exact | 432 | 168 | 38.9% | 1 | 8 |
| 50 m | norm_sim>=0.8 | 432 | 225 | 52.1% | 13 | 7 |
| 50 m | norm_sim>=0.6 | 432 | 273 | 63.2% | 38 | 11 |
| 100 m | raw_exact | 432 | 163 | 37.7% | 1 | 9 |
| 100 m | norm_be_ru_exact | 432 | 175 | 40.5% | 1 | 9 |
| 100 m | norm_generic_exact | 432 | 183 | 42.4% | 2 | 10 |
| 100 m | norm_sim>=0.8 | 432 | 242 | 56.0% | 19 | 10 |
| 100 m | norm_sim>=0.6 | 432 | 292 | 67.6% | 66 | 14 |
| 150 m | raw_exact | 432 | 169 | 39.1% | 1 | 9 |
| 150 m | norm_be_ru_exact | 432 | 181 | 41.9% | 1 | 9 |
| 150 m | norm_generic_exact | 432 | 189 | 43.8% | 2 | 10 |
| 150 m | norm_sim>=0.8 | 432 | 251 | 58.1% | 23 | 9 |
| 150 m | norm_sim>=0.6 | 432 | 302 | 69.9% | 83 | 13 |
| 300 m | raw_exact | 432 | 174 | 40.3% | 1 | 10 |
| 300 m | norm_be_ru_exact | 432 | 187 | 43.3% | 1 | 10 |
| 300 m | norm_generic_exact | 432 | 196 | 45.4% | 2 | 14 |
| 300 m | norm_sim>=0.8 | 432 | 259 | 60.0% | 30 | 15 |
| 300 m | norm_sim>=0.6 | 432 | 310 | 71.8% | 104 | 21 |

Rules: `raw_exact` equal strings; `norm_be_ru_exact` after NFKC, lower case, `ё`->`е`, `і`->`и`, `ў`->`у`, removing the apostrophes `'`, `’`, `ʼ` and punctuation; `norm_generic_exact` also dropping generic words (вуліца, вулица, праспект, парк, сквер, музей, царква, кафэ ...); `norm_sim` is the larger of the token Jaccard and the character sequence ratio of the normalised names.

Findings.

- Distance is not the limit. Moving the radius from 50 m to 300 m lifts exact-match recall only from 38.9 % to 45.4 % (generic words dropped). Names are the limit: only 38.3 % of the tag-linked Places have a name equal to one of their item's labels. Typical differences: a descriptor in the label ("Сквер імя Сымона Балівара" for "Сквер Сімона Балівара"; "Перамога (кінатэатр, Мінск)" for "Перамога"), Belarusian orthography variants ("Менска" in OpenStreetMap, "Мінска" in the label), and different names of one object ("Мінскі турэмны замак" and "Пішчалаўскі замак"). The ground truth itself is partly an OSM mapper's judgement.
- Similarity at 0.8 within 100 m finds 56.0 % with 19 Places where more than one item passes and 10 where only wrong items pass; at 0.6 within 100 m, 67.6 % with 66 ambiguous and 14 wrong. So a threshold between 0.6 and 0.8 is where the Curator's queue begins: the project's two-threshold design fits the data. The thresholds of this section are not the labelled sample ADR-0030 asks for; they only show where the curve lies.
- Where no link exists, exact normalised names within 150 m give 40 further matches for 6 946 untagged Places, none ambiguous (a precise but tiny gain).

### Advice

1. **Radius.** For point-like Places (buildings, churches, museums, monuments) use at most 100 m (covers 92 % of tag-linked offsets; 50 m covers 85 %). For areas (parks, squares, cemeteries, large complexes) use the distance to the polygon, or any entrance, not to the centre point: parks have a median offset of 33 m and a p90 of 362 m.
2. **Names.** Normalise with NFKC, lower case, `ё`->`е`, `і`->`и`, `ў`->`у`, strip apostrophes and punctuation, collapse spaces; compare every language variant of the Place (`name`, `name:be`, `name:ru`, `name:en`) with every name the source gives; compare as token sets plus character ratio and drop the generic type words before comparing. Taraškievica variants (`Менск`) are not covered by this normalisation and need a variant table (not evaluated). Latin brand names (Cofix, Varka) were matched as written; transliteration of Latin and Cyrillic forms is not evaluated.
3. **Ambiguity.** 13 % of named Places have a same-named twin within 300 m. Accept an automatic match only when exactly one candidate passes and the runner-up is clearly worse; send ties to the queue; for chains add the street address or house number as a tie-breaker (an address was the evidence for 54 of the 483 strict matches of the spike).
4. **Order.** Follow ADR-0030: explicit identifier first. Here that mostly means nothing: only 12 items carry a Google or Tripadvisor id, so almost every commercial match will be by position and name, with the queue as the real safety net.
5. **Venues.** The open base is empty for venues (11 of 2 688), so the commercial sources will decide that part of the popularity. Matching there is the least certain because of chains; this should be tested on a labelled sample of 100 venues when a source is first connected: not verified.

## Not verified / limits

- The hand-labelled top 100 is my judgement; the class-keyword filter was tuned after seeing it.
- The 90 medium-setting matches were taken as correct links without re-checking precision.
- Heritage category comes from the spike's cached copy of the state register (Minsk pages only); 44 codes were not found.
- Whether QRank filters automated traffic; the contents of `item_signals.parquet` beyond what the design document states.
- Offsets between OSM and commercial sources' coordinates; the identifier counts of Wikidata for Belarus depend on the country statement being present.
- OSMViews was read from the public file by range requests for the points needed (9.8 MB); the full raster was not downloaded.
