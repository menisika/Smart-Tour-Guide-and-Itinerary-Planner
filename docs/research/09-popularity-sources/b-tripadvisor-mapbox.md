# Popularity sources: Tripadvisor (A) and Mapbox (B)

Research date: 3 December 2026. No account, key or paid call was used. Page dates are the "last updated" stamps shown by the docs site; "undated" where none exists. Pages were read through a summarising fetch tool, so quotes are paraphrased and the numbers below should be re-read on the page before they go into an ADR.

**Key discovery for (A):** the "Tripadvisor Content API" the brief describes (5 000 free calls/month) is the *legacy* product. Its docs page says it is deprecated, and Tripadvisor's migration FAQ gives **31 August 2026** as the sunset of the legacy API keys, so it is already past. The live product is **Tripadvisor Terra** (package "Discover"), with different pricing, a different free allowance and much stricter terms. The report below is about Terra, with the legacy figures noted for contrast.

## Summary table - (A) Tripadvisor (Terra, Discover package)

| Item | Finding |
|---|---|
| Fields | `traveler_ratings.overall` (rating, count), `subratings`, `breakdowns`, `language_counts`; `rankings` (rank, total, display_text); categories; coordinates; urls. Same Location schema for attractions and restaurants (field presence by type not verified) |
| Account from PL / BY | PL: no stated bar, not verified. BY: terms bar users from OFAC-prohibited countries; whether Belarus residents qualify is not verified (ask Tripadvisor) |
| Price, 700 Places once | 700 details by known ID: 700 entities, inside the 1 000 free (one-time) = USD 0. With search matching: about USD 6 (1 result per search) to about USD 43 (5 per search) to about USD 140 (20 per search); see section 2 |
| Price, 700 monthly | 700 x USD 0.015 = **USD 10.50** per month (once the lifetime free 1 000 is spent), plus tax |
| Free tier | First 1 000 billable entities per account, lifetime, no monthly reset. (Legacy: 5 000 per month, now sunset) |
| Coverage of Minsk | Restaurants: 848 results (Tripadvisor page, undated). Attractions: no single total readable; category counts overlap (e.g. Monuments & Statues 118, Specialty Museums 37, Parks 14) |
| Matching | Nearby search (lat/lon, radius max 8 km, category) and text search; Wikidata P3134 holds the Tripadvisor ID (probably the same as Terra `id`, not verified) |
| Storage terms | Caching Policy: only the Location ID may be stored; any other content may not be cached, copied or stored, unless the contract says so |
| Verdict | **Poor fit as a swappable popularity input.** Cheap to measure (the free 1 000 covers a 100-Place sample), but the terms forbid storing ratings, forbid combining ratings with other ratings or altering ranking, require a public consumer app with Tripadvisor marks, and an allowlist gate may block reads. Worth a measurement only if the owner will sign a bespoke contract |

## Summary table - (B) Mapbox Search Box

| Item | Finding |
|---|---|
| Fields | Docs example shows `rating` and `popularity` in POI metadata (Michigan Stadium: 4.61, 0.999). No review count documented. Geocoding v6 has none |
| Coverage / Belarus | Docs: "United States, Canada, and Europe". Belarus not mentioned; not verified |
| Account from PL / BY | Not verified (docs and pricing page silent) |
| Price | Search Box sessions: 2 500 free per month, then USD 11.50 per 1 000 (a preview price of USD 3.00 per 1 000 is also shown). Permanent geocoding USD 5.00 per 1 000 |
| Storage | Search Box results "only available for temporary use"; storing needs Mapbox sales |
| Verdict | Possible cheap test of `popularity`, but the field is undefined, Belarus coverage is unproven and storage is barred. Low priority |

## (A) Tripadvisor Terra - answers

### 1. Fields
- Location Details (https://docs.terra.tripadvisor.com/reference/locationget.md, updated 2026-09-28) returns, when data exists: `traveler_ratings.overall {rating, count, icon_url}`, `subratings {type, type_name, rating, count}`, `breakdowns {rating_name, rating, count}`, `language_counts {language, count}`; `rankings {category, category_id, display_text, rank, total, geo, geo_id}`; `categories`, `awards`, `price_level`, `opening_hours`, `coordinates`, `urls {tripadvisor, official, menu}`, `status`. Fields with no data are omitted.
- Ranking "#N of M" is `rank`/`total` plus a ready `display_text` (the exact text format was not read).
- One schema serves all location types, so attractions and restaurants alike carry these objects. Whether each type actually fills subratings (for example food/service for restaurants) is **not verified**.
- Search results embed the full Location, so nearby/text search already carry rating and count (https://docs.terra.tripadvisor.com/reference/locationsnearbyget.md, undated). Catalog search returns `overall_rating` only; location endpoints return review counts (https://docs.terra.tripadvisor.com/docs/guide-for-when-to-use-catalog-search-vs-location-search.md, undated).
- Languages: `locale` parameter, repeatable. `ru-RU` and `en-US`/`en-UK` are supported; Belarusian is not listed (https://docs.terra.tripadvisor.com/docs/locales.md, updated 2026-09-18). Locale affects names, descriptions, addresses and enum labels; ratings and counts are not language-dependent (only `language_counts` splits by language).
- Details for a location not on the allowlist return 404, not a partial record (same page).

### 2. Price and quota
- Terra Discover: first 1 000 billable entities per account free, one-time, not monthly. Then per entity: 1-1 000 USD 0.01500; 1 001-2 000 0.01350; 2 001-3 000 0.01215; 3 001-4 000 0.01094; 4 001-5 000 0.00984; 5 001+ 0.00900, aggregated per monthly invoice cycle (https://docs.terra.tripadvisor.com/docs/usage-based-pricing.md, updated 2026-06-16). The page says final prices come from the signed order.
- Metering: location details, location search, nearby search and catalog search count **one entity per location ID returned**; reviews and photos one per location per call; multi-get counts each ID. 4xx/5xx are free.
- Limits: Discover 10 requests/second and 10 000 calls/day per API; search and nearby share a lower limit; 429 on excess (https://docs.terra.tripadvisor.com/docs/api-access-and-limits.md, updated 2026-06-18).
- Legacy API: 5 000 free calls per month confirmed by the migration FAQ (https://docs.terra.tripadvisor.com/docs/faq.md, updated 2026-06-18), but the legacy keys sunset 2026-08-31. A search summary says some sources claim the legacy API stopped taking new applications (third-party, unreliable); the FAQ does not say.

Calculations (my arithmetic; assumes the free 1 000 is deducted first, which the page does not state):
- (a) One-time, IDs already known from Wikidata P3134 for some Places: 700 details = 700 entities = USD 0 (inside the free 1 000).
- (a) One-time, matching by search, then details. Cost depends on results per search (not verified; nearby page size is 1-20, default 20):
  - 1 result per search: 1 400 entities, 400 billable x 0.015 = **USD 6.00**.
  - 5 per search: 4 200 entities, 3 200 billable = 15.00 + 13.50 + 12.15 + 2.19 = **USD 42.84**.
  - 20 per search: 14 700 entities, 13 700 billable = 15.00 + 13.50 + 12.15 + 10.94 + 9.84 + 78.30 = **USD 139.73**.
  - Cheaper route: a handful of nearby calls on a grid over Minsk, then match locally by name and coordinates; each ID returned is still billed once, so budget about 700-2 000 entities. Catalog search is described as not for high volume; billing for it is one entity per ID.
  - Against the USD 20 budget, only the known-ID path or a small, narrow search path fits.
- (b) Monthly refresh of 700 by ID: 700 x 0.015 = **USD 10.50**, excluding tax. Refresh is moot under the caching policy (see 6).

### 3. Account
- Sign-up is at tripadvisor.com/developers ("Get Started"); the page text was not readable by the fetch tool, and the docs overview only says to contact the Business Development Team or use the dashboard (https://docs.terra.tripadvisor.com/docs/overview.md, updated 2026-09-07). Approval, card at sign-up, and business details are **not verified**.
- The Master Terms (https://docs.terra.tripadvisor.com/docs/api-master-terms.md, updated 2026-06-16) say: the "Customer" is the entity named at sign-up; the "Customer Application" (a website or mobile app the customer owns and operates) is listed at sign-up; fees are billed monthly to a payment method on file. So a card and a named app/site are effectively expected.
- Consumer product: the licence is for display through the Customer Application to end users; display must not be internal-only, except a limited internal AI-testing licence (same terms, 3.1.1, 3.1.2).
- Poland: nothing stated that bars it; not verified. Belarus: terms say no person from a country prohibited under US export/OFAC rules may use the service, and no Prohibited Person (6.1(ii)). Belarus is under US sanctions programmes (my general knowledge, not on the page), so a Belarus account is **a real risk; ask Tripadvisor before attempting**. Prefer the Polish account.
- The Discover docs do not say whether a Discover key sees all locations or only an allowlist. The allowlist guide says it "depends on your agreement" (https://docs.terra.tripadvisor.com/docs/guide-for-managing-allowed-locations.md, undated). Number of allowlist IDs and any billing for it are not stated. This is the biggest unknown.

### 4. Coverage of Minsk
- Restaurants: "848 results" at https://www.tripadvisor.com/Restaurants-g294448-Minsk.html (undated; read once, first 100 000 characters only).
- Attractions: https://www.tripadvisor.com/Attractions-g294448-Activities-Minsk.html shows no total. Category counts: Monuments & Statues 118, Architectural Buildings 51, Specialty Museums 37, Points of Interest & Landmarks 35, Churches & Cathedrals 24, Shopping Malls 23, Casinos 22, Art Galleries 22, Theaters 15, Parks 14, Art Museums 9, History Museums 7, Theme Parks 5, Historic Walking Areas 4, Science Museums 3; categories overlap and must not be summed. Total attractions: **not verified**. Latest review seen was dated 17 Nov 2026, so the page is current.
- Minsk geo ID is 294448 (from the URLs). Top attraction seen in a search snippet: Museum Strana Mini, 4.9 from about 1 200 reviews (search snippet, undated).

### 5. Matching
- Nearby search: centre (`lat`, `lon`, `radius` up to 8 km / 5 mi), or around a `location_id`, or a bounding box; `category` = RESTAURANT / ATTRACTION / HOTEL; `locale`; `min_rating`; `size` 1-20; max 60 results per centre (offset cap 40); sort by distance possible (https://docs.terra.tripadvisor.com/reference/locationsnearbyget.md).
- Text search: `locationssearch` (https://docs.terra.tripadvisor.com/reference/locationssearch.md): the parameters were **not read**; check them with a key (old API had `searchQuery`, `latLong`, `radius`, `category`, `language`; Terra uses `locale`).
- Wikidata P3134 "Tripadvisor ID" (https://www.wikidata.org/wiki/Property:P3134, undated) holds a number of up to 8 digits taken from the place URL: the digits after `-d` when present (else `-g`, a geo). So for a Place with a d-number the ID is available without searching, with a single-value constraint. That the Terra `id` equals this d-number is very likely (Terra says legacy endpoints stay the same) but **not verified**. OSM also has a `contact:tripadvisor` key (same page). Coverage of P3134 in Minsk: not measured.
- ID stability: not addressed in the Terra docs (the FAQ says so); Wikidata page gives no guidance. **Not verified.**

### 6. Terms (one line each; Master Terms, updated 2026-06-16, Caching Policy updated 2026-04-30)
- Storage: only the Location ID may be stored, "solely to improve the speed"; no other content may be cached, copied, downloaded, stored or indexed unless the contract allows it (https://docs.terra.tripadvisor.com/docs/caching-policy.md). Copies must be deleted on termination.
- Attribution: a Tripadvisor Mark and a link back to the Tripadvisor page must be shown; displays of Tripadvisor material must be non-indexable by search engines; logo rules are in an external brand guideline (not read) (https://docs.terra.tripadvisor.com/docs/display-requirements.md, updated 2026-11-02).
- Display: content must be shown as returned; ratings and rankings may not be shown selectively; display order may not be modified, sorted or altered; reviews under 200 characters may not be cut, longer ones may be cut with a note and a link.
- Combining: Tripadvisor content may not be combined with other content, "such as aggregating Tripadvisor ratings with other ratings"; during the term similar content may not be displayed alongside it. **This directly conflicts with a composite popularity value**, even if the stored-data ban is waived.
- AI: grounding or other AI use only for internal non-commercial testing; otherwise a separate agreement.
- Fees: may change on 30 days' notice; unpaid fees carry 1.5% per month.

### 7. Not verified, and how to check with a key on 100 Places
1. Whether the Discover key reads Minsk Places or the allowlist blocks them: call Location Details for 100 IDs; count 404s. Check Catalog search is not gated.
2. Result count per search (drives cost): run 20 text searches, log `pagination.total_elements` and how many IDs are billed.
3. Field fill rate: for 100 Places (attractions and restaurants split), record presence of `traveler_ratings.overall`, `subratings`, `rankings`, `recommended_visit_length`; compare with the site page.
4. P3134 match: for Places with a P3134 value, fetch details and check name/coordinates agree; measure the share of Places with P3134.
5. Locale: request `ru-RU` and `en-US`, confirm the names returned.
6. Billing: confirm the dashboard bills entities as documented (100 details plus about 100-300 search entities fits inside the free 1 000).
7. Account: ask Tripadvisor in writing whether a Belarus-resident entity may sign up, whether a not-yet-launched app is acceptable, and whether a contract can allow storage and compositing.

## (B) Mapbox - answers
- **Popularity-like field:** yes in documentation. Search Box `/retrieve` example metadata shows `rating` and `popularity` (4.61 and 0.999 for Michigan Stadium). The fields are not described in the field tables, review count is not documented, and `/forward` accepts `minimum_rating` "if rating data is available" (https://docs.mapbox.com/api/search/search-box/, undated). Geocoding v6 returns no rating, popularity or reviews and no longer provides POI data (https://docs.mapbox.com/api/search/geocoding/, undated). Meaning and source of `popularity` are **not verified**.
- **Regions:** docs say the Search Box API supports "the United States, Canada, and Europe"; no per-country list; Belarus and Russia not mentioned. A search result mentions a per-country data coverage table at https://docs.mapbox.com/help/dive-deeper/mapbox-data (not read). Belarus: **not verified**.
- **Price / free tier:** Search Box sessions: 2 500 free per month, then USD 11.50 per 1 000 sessions (an introductory preview of 500 free and USD 3.00 per 1 000 is also shown); a session is a `/suggest` run plus one `/retrieve`. `/forward`, `/category`, `/reverse` are billed per request. Rate limit 10 requests/s on the Search Box docs. Geocoding temporary: 100 000 free per month; permanent: USD 5.00 per 1 000, no free tier (https://www.mapbox.com/pricing, undated; page itself notes the preview/standard ambiguity).
- **Account PL / BY:** not stated anywhere read. Card requirement for the free tier not stated; permanent geocoding needs a card on file or an enterprise contract (Geocoding docs). Not verified.
- **Storage:** Search Box data is "only available for temporary use"; storing needs Mapbox sales. Geocoding "temporary" results may not be cached; "permanent" (`permanent=true`) may be stored but only for geocoding, not POI search; docs also say responses may be used only with a Mapbox map (note a sample response carries a "may not be retained" line, which conflicts with the permanent wording).
- **Plain conclusion:** Mapbox exposes at most an undocumented `popularity` score on Search Box POIs in supported regions; there is no review count; Belarus coverage is unproven and storage is barred. Check with one `/forward` call per 10-20 Minsk POIs only if the owner wants the data point; no key was used here.
