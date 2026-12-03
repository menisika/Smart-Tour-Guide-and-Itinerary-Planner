# Popularity sources: (A) 2GIS and (B) Foursquare

Research date: 3 December 2026. Public pages only; no account, key or API call used. "NV" = not verified. Page dates are as stated on the page; most pages show only a "© 2026" footer, which is a copyright year, not a revision date.

## Summary table (A) 2GIS Places API

| Item | Finding |
|---|---|
| Coverage of Minsk | Minsk is a 2GIS city (dev.by report of its first Belarus project; 2gis.by exists; undated). No official dated list of Belarus cities found. Quality/completeness of Minsk POIs: NV |
| Fields | `items.reviews` sample response holds `general_rating`, `general_review_count`, `rating`, `org_review_count`. Not marked as needing special access on the field reference. Whether the demo key returns them: NV |
| Account from PL / BY | Free registration in Platform Manager. Contracting entity is DoubleGIS LLC, Novosibirsk, Russia. Payment methods, sanctions position for PL/BY buyers: NV (docs silent) |
| Price, 700 once | Demo key: free, 1 month, once per account, 1,000 requests per service. ~700 requests fit inside the demo, so 0 if the review fields are returned. Otherwise smallest paid tier is 6,700 RUB for 10,000 units |
| Price, 700 monthly | 700 requests/month fit the smallest tier: 6,700 RUB per month (USD conversion not computed: no rate sourced). 10% off if paid yearly. Paid-only route; no free monthly tier found |
| Free tier | Demo key only (one month, 1,000 requests, once). Nothing recurring |
| Matching | Text search `q` + `point` + `radius` (up to 50,000 m with `q`), `page_size` max 50. No Wikidata property for a 2GIS ID found. Lookup by object ID is supported. ID stability: NV |
| Storage terms | License agreement text not found; storage/caching/other-map limits NV. Billing only counts HTTP 200/204 responses |
| Verdict | Cheapest to test (free demo covers 700 lookups) and the only source with a Belarus-native directory, but terms, field availability and account route are all unverified. Test with the demo key first; subscription only after reading the license |

## Summary table (B) Foursquare Places API and FSQ OS Places

| Item | Finding |
|---|---|
| Coverage of Minsk | Official "supported countries" page claims 100M+ POIs in 247 countries and territories; the per-country table (an embedded notebook) could not be read, so a Belarus count is NV. Row counts there date from April 2023. User-created Foursquare lists for Belarus/Minsk exist, which shows only that some venues exist |
| Fields | `rating`, `popularity`, `stats` (total_photos, total_ratings, total_tips), `tips`, `hours`, `price`: all Premium. Pro (default) gives no popularity signal. OS Places has none of these fields |
| Account from PL / BY | Free developer sign-up; card not required on Pay As You Go (docs say a card is recommended). Terms require you not be on a sanctions list; no named embargoed countries. Belarus-specific position: NV |
| Price, 700 once | 700 Premium calls at $18.75 per 1,000 = $13.13 (about $13.1). 1,400 calls (search then details) = $26.25, over budget unless a free credit applies |
| Price, 700 monthly | 700 Premium Place Details calls = $13.13 per month. Pro-only (no popularity) = $3.00 after 500 free calls |
| Free tier | Conflicting: pricing page table shows 0 to 500 Pro calls free; the same page says "up to 10,000 free calls" on Pro in the sandbox; one search snippet says $200 credit. Premium has no free tier listed |
| Matching | Place Search (name + `ll`), Place Match endpoint. P1968 holds 24-hex IDs; `fsq_place_id` is described as "formerly venueid or fsq_id", so P1968 is probably usable, but identity of the strings is NV |
| Storage terms | Pay As You Go: no caching of anything except IDs (unlimited for venue/place ID). Enterprise: 24 h local-device caching only. Attribution required ("Powered by Foursquare") |
| Verdict | Only source with an explicit `popularity` score. Premium is affordable ($13 for 700) and the Wikidata link is helpful, but Belarus density is unknown and the storage terms forbid keeping the values. Measure on 100 Places first (about $1.88) |

## 1. Coverage

### (A) 2GIS
- Minsk: dev.by reported the launch of 2GIS in Minsk (mobile apps and 2gis.by), called the company's first Belarus project. Undated in the snippet. https://devby.io/news/2gis-minsk
- A Stalin Line complex partner page says 2GIS covers businesses throughout Minsk. Undated. https://stalin-line.by/en/orientirujtes-v-istoricheskom-komplekse-liniya-stalina-s-pomoshchyu-2gis/
- Conflict: English Wikipedia's country list for 2GIS omits Belarus (appears out of date). https://en.wikipedia.org/wiki/2GIS
- The 2GIS developer home page ("as of november 2026", DoubleGIS LLC) mentions "cities in Russia and CIS countries" but its numbers rendered as 0 and cannot be used. Company site is said to cite 1,462 cities in 7 countries (via search snippet, not a page I read). https://dev.2gis.com/
- The Places API overview states it returns only active (operating) objects and names no countries. https://docs.2gis.com/en/api/search/places/overview (© 2026)
- NV: how complete Minsk sights, parks and cafes are in the API, and whether an API key for the cloud API returns Belarus data (the on-premise/cloud region scope is not stated).

### (B) Foursquare
- Claim: 100M+ POIs across 247 countries and territories; per-country table embedded as a notebook; "row counts reflect our data as of April 2023". The Belarus row was not readable. https://docs.foursquare.com/data-products/docs/supported-countries
- OS Places: about 104.5M records in the 2024-11-19 release (Simon Willison's count). Most recent release path seen: dt=2026-01-12. https://simonwillison.net/2024/Nov/20/foursquare-open-source-places ; https://huggingface.co/datasets/foursquare/fsq-os-places (gated, requires accepting contact-sharing)
- No published Belarus or Minsk count found. Not downloaded. To count: filter `country='BY'` in the Parquet release (a filtered read, which the owner can decide to do).

## 2. Fields

### (A) 2GIS
- Field reference for `/3.0/items`: `items.reviews` = review statistics; sample nests `general_rating`, `general_review_count`, `rating`, `org_review_count`. No special-access marking for these. `fields` syntax uses the `items.` prefix; whether `items.reviews.general_rating` sub-keys are accepted separately is NV. https://docs.2gis.com/en/api/search/places/reference/3.0/items
- Fields that do need a separate purchase: `items.contact_groups`, `items.floors`, `items.employees_org_count`, ITIN, trade licence, FIAS/OKATO/OKTMO and building-structure fields. https://docs.2gis.com/en/api/search/places/overview ; https://docs.2gis.com/en/platform-manager/subscription/pricing
- No visit or foot-traffic field was seen. Rating and review count are the popularity proxies.
- NV: whether the demo key returns reviews, and how many Minsk Places have a non-zero count.

### (B) Foursquare
- Current API reference (response fields): `rating` (0.0 to 10.0), `popularity` (0 to 1, 6-month foot traffic), `stats` (total_photos, total_ratings, total_tips), `tips`, `hours`, `hours_popular`, `price` are all Premium. `social_media`, `related_places`, `date_closed` are Pro. If no fields are requested, all Pro fields come back; Premium fields must be requested by name. https://docs.foursquare.com/fsq-developers-places/reference/response-fields (undated)
- Bulk data schema page adds: popularity is computed within each country and the top POI scores .9999. There is no field named `stats` in bulk (closest: total_photos, total_tips). https://docs.foursquare.com/data-products/docs/places-pro-and-premium
- FSQ OS Places: 26 fields (fsq_place_id, name, coordinates, address parts, tel, website, email, social ids, categories, dates, geometry). No rating, popularity, stats, tips, hours or price. https://docs.foursquare.com/data-products/docs/places-os-data-schema

## 3. Price and quota

### (A) 2GIS
- Prices are in RUB, monthly packages of "billing units" (one successful HTTP 200 or 204 request = one unit): 10,000 = 6,700; 30,000 = 15,000; 50,000 = 20,000; 100,000 = 30,000; 300,000 = 46,700; 500,000 = 63,400 RUB, and so on up to 5,000,000 = 250,000. Limit 600 units per minute. 10% off for a one-year subscription. No effective date on the page. https://docs.2gis.com/en/platform-manager/subscription/pricing
- The price per 1,000 is therefore 670 RUB at the smallest tier (6,700 / 10 thousand).
- Demo key: created once per account, valid one month, each service limited to 1,000 requests. https://docs.2gis.com/en/platform-manager/demo-key ; https://docs.2gis.com/en/platform-manager/subscription/purchase
- A third-party scraper page says the demo returns about 50 results per search; treat as unverified.
- (a) One-time, 700 Places: about 700 requests (one search by name + point each, `page_size` up to 50, so fewer if grouped) = inside the free demo. If the demo lacks review fields: 6,700 RUB for one month.
- (b) Monthly refresh by ID: 700 requests = 6,700 RUB per month (smallest tier, since no smaller tier is listed). Batch by several IDs in one request: NV.
- RUB to USD: not converted; no sourced rate. The budget (USD 20) cannot be checked against 6,700 RUB without one.

### (B) Foursquare
- Pro: 0 to 500 calls $0; 501 to 100,000 $15.00 per 1,000; 100,001 to 500,000 $12.00; above that $9.00. Premium: 0 to 100,000 $18.75; to 500,000 $15.00; above $11.25. Ask API: $30 (Pro) and $36 (Premium) per 1,000. Pricing page undated. https://foursquare.com/products/pricing/
- Upcoming-changes page: Pro rates effective 1 June 2026; "500 free Pro calls"; legacy V3 endpoints deprecated 15 May 2026; page last updated 5 October 2026. https://docs.foursquare.com/developer/reference/upcoming-changes
- Free tier conflict: the pricing page shows 500 free Pro calls and, in the same page, "up to 10,000 free calls" in the sandbox (one-time or monthly not stated); a search result mentioned $200 monthly credit, from older material. Current developer-console offer: NV. Master terms: free monthly credits refresh on the 1st, no rollover; paid credits expire after 12 months. https://foursquare.com/legal/terms/developermasterterms/ (last updated 29 Feb 2024)
- (a) One-time: 700 Premium calls (search with popularity, rating, stats in `fields`) = 700 x $18.75/1000 = $13.13. If a Place needs a search and then a details call, 1,400 = $26.25. Fits USD 20 only with one call each.
- (b) Monthly by ID: 700 Place Details Premium = $13.13 per month. Pro-only fields would be 200 paid calls = $3.00, but gives no popularity.
- A free credit, if it applies, would reduce these; NV.

## 4. Account

### (A) 2GIS
- Register in Platform Manager, then "Create a Demo Key"; no other eligibility stated. https://docs.2gis.com/en/platform-manager/demo-key
- A subscription is bought through Platform Manager; extra data access via the sales team. https://docs.2gis.com/en/platform-manager/subscription/purchase
- Contracting party: DoubleGIS LLC, Novosibirsk, Russia (Platform ID agreement). https://law.2gis.ru/en/platform-id
- PL / BY: not covered anywhere I could read. Payment methods for non-residents, sanctions: NV. Ask api@2gis.com (listed as support contact). A Russian entity as counterparty for a Polish account is a legal question for the owner; I am not asserting a rule.

### (B) Foursquare
- Sign up free; new accounts are Pay As You Go; card not required but recommended; flow is sign up, create app in Developer Console, generate key. https://docs.foursquare.com/developer/docs/manage-organization-billing ; https://docs.foursquare.com/docs/places-api-getting-started
- Terms require you to represent you are not on a US or foreign sanctions list; no country list. https://foursquare.com/legal/terms/developermasterterms/
- PL: nothing prohibits it in what I read. BY: unsupported-country list not found; Belarus-specific sanctions screening and card acceptance: NV.

## 5. Matching

### (A) 2GIS
- Search by `q` (1 to 500 chars) with `point` as "lon, lat" and `radius`; filter by `type`; fetch by object ID; lookups by website, phone etc. need extra purchase. https://docs.2gis.com/en/api/search/places/reference/3.0/items
- No Wikidata property for a 2GIS ID found in search. OSM keys not checked. NV: any ID stability guarantee; 2GIS firm and branch IDs appear in place URLs.

### (B) Foursquare
- Wikidata P1968 "Foursquare venue ID": values must match `[0-9a-f]{24}`; page last edited 24 Sep 2026; number of uses not stated. https://www.wikidata.org/wiki/Property:P1968
- `fsq_place_id` is described as "formerly known as venueid or fsq_id"; legacy v3 migration says Venue IDs "have been replaced with FSQ_IDs". Identity of old and new strings is not stated. https://docs.foursquare.com/data-products/docs/places-os-data-schema ; https://docs.foursquare.com/fsq-developers-places/reference/migration-guide
- OS Places has a redirect field for merged records (ID continuity after merges). IDs and the new host `places-api.foursquare.com` need header `X-Places-Api-Version` (default 2025-06-17 in a snippet).
- Name + coordinates search and a Place Match endpoint exist (pricing page lists Place Match as Pro/Premium).

## 6. Terms (one line each)

### (A) 2GIS
- Storage/caching: not found. The license agreement text was not read (copyright page only lists third-party credits). NV
- Attribution/display: NV
- Combining with other data or other maps: NV. Ask before use.

### (B) Foursquare
- Storage: Pay As You Go and Sandbox: no caching except IDs, which are unlimited; Enterprise: 24 h local-device caching. Page updated 2026-02-12. https://docs.foursquare.com/developer/reference/usage-guidelines-personalization-apis
- Attribution: credit Foursquare visually or contextually; self-service agreement says "Powered by Foursquare" on pages showing Places Data. https://foursquare.com/legal/terms/apilicenseagreement (29 Feb 2024)
- Combining/other maps: not addressed; "Calculated Scores" (a category that may include popularity/rating) are limited to internal use; no bulk sharing to third parties; use must not compete with Foursquare. Read the Platform & AUP before use.
- OS Places: Apache 2.0, but contains no popularity data.

## 7. Not verified, and a 100-Place test with a key

Pick 100 Places: 70 sights/museums/parks and 30 cafes, some with Wikidata Q-items, some without.

### 2GIS (demo key, free, 100 of 1,000 requests)
1. Does a name + point search return the right object for each Place? Record the hit rate, and how many are the top result.
2. Does `fields=items.reviews` (and the sub-keys) return `general_rating` and `general_review_count`? Share non-zero, and the spread (is it discriminating?).
3. Does the response differ for a demo key (cut fields or 50-result cap)?
4. Re-run by ID after a week to check ID stability and refresh behaviour.
5. Ask 2GIS: contracting entity, PL and BY payment, storage and attribution terms.

### Foursquare (about $1.88 at Premium, or free if a credit applies)
1. Does the account show any free credit? Check the console before spending.
2. Search with `fields=fsq_place_id,name,rating,popularity,stats` using the name and `ll`; hit rate; for those with P1968, compare to the returned ID.
3. Share of the 100 with popularity and rating present; how many have `stats.total_ratings` above 0; tie rate in popularity.
4. Check `popularity` is country-normalised for BY (the top Minsk POI near 1?) and compare ranking to Wikidata page views.
5. Count BY rows in OS Places with a filtered Parquet read (owner's call) and the Belarus row of the supported-countries table.
6. Confirm with Foursquare whether storing scores for ranking is allowed on Pay As You Go.

### Sources not readable or refused
- docs.foursquare.com pages returned 429 or 404 on first tries; the ones cited above did load on retry.
- 2GIS license agreement text: not found via search.
