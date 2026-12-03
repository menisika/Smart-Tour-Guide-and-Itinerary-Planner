# 09. Sources of popularity: the open base and the place services

|                 |                                                                                                                                                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Date**        | 3 December 2026                                                                                                                                                                                                                                           |
| **Purpose**     | What each candidate Source of popularity (ADR-0015, point 7, as amended on 3 December 2026) gives for the Places of Minsk, what it costs, and what its terms allow — before the open base is built (S1.1-10) and before the owner decides on a restricted Source |
| **Parts**       | [A. Google Places](09-popularity-sources/a-google-places.md) · [B. Tripadvisor and Mapbox](09-popularity-sources/b-tripadvisor-mapbox.md) · [C. 2GIS and Foursquare](09-popularity-sources/c-2gis-foursquare.md) · [D. The open base and the identifiers](09-popularity-sources/d-open-base-and-ids.md) |
| **Code**        | [`spikes/popularity-sources/`](../../spikes/popularity-sources/README.md) reproduces part D                                                                                                                                                              |
| **Method**      | A–C read the public pages of each service; no account, key or paid call was used. D measured the open data against the 7 656 routable Places of the city-data spike (OpenStreetMap extract of 22 November 2026)                                           |

Terms with a capital letter are those of the [glossary](../../GLOSSARY.md). Prices are in US dollars as the pages stated them on the day; every figure is sourced in its part.

---

## 1. Summary

1. **QRank is the open signal of attention, and it is thin.** The plain sum of page views over 52 weeks across all Wikimedia projects, CC0, rebuilt daily (126 MB). It reaches 80 % of the Places that carry a Wikidata link, but only 8.2 % of all routable Places. Its top hundred items in the city include 53 that are no place to visit — organisations, events, prisons — so it counts only through a Place's own link (part D, §1).
2. **Two open signals add nothing.** OSMviews has no relation to QRank (Spearman −0.016) and follows the distance from the centre; the count of Wikipedia sitelinks follows QRank almost exactly (Spearman 0.926) (part D, §4–5).
3. **Significance is there, but not where expected.** Wikidata marks 777 items "Cultural heritage of Belarus" and holds no category; the category is in the state register, joined by the register code (P632). Wikivoyage links only the city itself; its use is the listings inside the city's articles — 113 in Russian, 96 in English. `tourism=attraction` marks 220 Places (part D, §2).
4. **No identifier leads to a place service.** Wikidata names Google Maps for 9 of 2 808 items, Tripadvisor for 4, Foursquare, 2GIS and Yandex for none; OpenStreetMap tags name none. A restricted Source is matched by name and distance, which finds the right item about half the time and meets a same-named twin within 300 m for 13 % of Places (part D, §3, §6).
5. **Google Places is the one restricted Source worth a sample now.** Rating and review count for 700 Places cost nothing inside the monthly free caps, from a billing account in Poland. Its terms forbid keeping the values, which the local stage allows (ADR-0011, point 13) and publication would not (part A).
6. **The others are poor fits today.** Tripadvisor's free legacy API ended on 31 August 2026 and its successor forbids storing ratings or combining them with others (part B); Foursquare has no free tier for its popularity fields and Belarus coverage is unknown (part C); Mapbox does not claim Belarus (part B). 2GIS is the only Belarus-native directory and has a one-month demo key, but its contract is Russian and its terms were not found (part C).

## 2. The open base

| Signal                         | Family       | Coverage of routable Places              | What it adds                                    | Decision for S1.1-10                         |
| ------------------------------ | ------------ | ---------------------------------------- | ----------------------------------------------- | -------------------------------------------- |
| QRank                          | attention    | 8.2 % (80 % of linked Places)            | the one open measure of attention               | on                                           |
| Heritage category              | significance | 742 items in the city carry the heritage mark | the state's own ranking of value             | on, if the category can be read from P632    |
| Wikivoyage listing             | significance | 54 (ru) and 26 (en) listings match a Place | what travel writers chose                     | on, from the listings                        |
| `tourism=attraction`           | significance | 220                                      | what mappers chose                              | on                                           |
| Languages of a Place's article | significance | 1 877 items have at least one            | nearly the same order as QRank (0.926)          | per the configuration; redundant with QRank  |
| OSMviews                       | attention    | every Place                              | distance from the centre, not attention         | not built                                    |

## 3. The place services

| Service           | Signal                        | 700 Places once | 700 Places monthly | Free allowance                       | May the value be kept       | Fit                                   |
| ----------------- | ----------------------------- | --------------- | ------------------ | ------------------------------------ | --------------------------- | ------------------------------------- |
| Google Places     | rating, number of ratings     | $0              | $0                 | 1 000 Enterprise calls per SKU a month | no (Place ID only)        | best; sample first                    |
| 2GIS              | rating, number of reviews     | $0 (demo)       | 6 700 RUB          | demo key: one month, 1 000 requests  | not found                   | optional sample                        |
| Foursquare        | `popularity`, ratings, stats  | about $13       | about $13          | none for Premium fields              | no (IDs only)               | low: coverage unknown                  |
| Tripadvisor Terra | rating, count, ranking        | $0 (by ID)      | $10.50             | 1 000 entities once                  | no; no combining            | poor                                   |
| Mapbox            | `popularity`, `rating`        | —               | —                  | 2 500 sessions a month               | no                          | low: Belarus not claimed               |

## 4. What a sample of Google Places needs from the owner

Nothing of it is done without the owner's yes (`CLAUDE.md`):

1. A Google Cloud billing account with a Polish billing address and card — a Belarus address is unverified and risky (part A, §3).
2. A project with the Places API (New) enabled, and one API key restricted to that API, with a quota of at most 1 000 Text Search Enterprise and 1 000 Place Details Enterprise requests a day and a budget alert, so that a mistake cannot cost money.
3. The key handed to the local environment as configuration, never in a file of the repository.

The sample: 100 Places of the city, chosen across kinds and across QRank levels, plus the owner's set of about forty Places marked "must see", "worth it" and "for locals" (S1.1-10, owner only). It measures how many of them Google finds by name and distance, and whether its counts order the owner's set better than the open base does.
