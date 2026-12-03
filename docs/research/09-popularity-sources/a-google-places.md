# Google Places API (New) as a popularity source for Promenade (research, 3 December 2026)

Method note: Google's documentation pages carry no visible date. Wherever a date is given below it is the date the page states. Pricing, data-field, text-search, place-details and policy pages were read through a page-summarising fetch tool; the two Terms pages (Service Specific Terms, Maps Platform Terms, Prohibited Territories) were read as raw text and are quoted from the primary text. Nothing was called with a key; nothing was signed up for.

## Summary table

| Item | Finding |
|---|---|
| Fields | `rating` and `userRatingCount` (Enterprise tier on Text Search, Nearby Search, Place Details). `reviews` is Enterprise + Atmosphere. No "popular times" / busyness field is documented in the field lists read. Nearby Search can rank by `POPULARITY` (rank only, no score returned). |
| Account from Poland | Yes, in principle: PLN card billing is listed. Card plus a $0-$1 authorisation hold; $300 / 90-day trial for first-time customers. A Polish billing address puts the project under the EEA terms (July 2025). |
| Account from Belarus | Not verified, and risky. Belarus is not on Google's Maps "Prohibited Territories" list and not in the Cloud Billing currency table; no official page says billing is blocked or allowed. Google has restricted Belarus billing in other products (Play, Ads bank transfers). Use the Polish account. |
| Price, 700 Places once | $0 inside the free caps (one Text Search Enterprise call per Place = 700 < 1,000 free). Without free caps: $24.50. |
| Price, 700 Places monthly | $0 inside the free cap (Place Details Enterprise, 700 < 1,000 free). Without the cap: $14.00 per month. Headroom: 300 calls. |
| Free caps | Essentials 10,000; Pro 5,000; Enterprise 1,000 per SKU per month; IDs Only unlimited. Reset monthly, Pacific time. |
| Matching | `places:searchText` with `textQuery`, `locationBias` circle (max 50 km), `includedType` + `strictTypeFiltering`, `languageCode`, `regionCode=BY`. Place Details accepts a Place ID only. No documented CID-to-Place-ID conversion; no documented OSM tag. |
| Storage terms | Place IDs: may be stored indefinitely. Lat/lng: 30 days. Ratings and counts: no express caching permission, and the No Scraping / No Caching clauses forbid storing Places information. Attribution required. |
| Verdict | Cheap and easy to try: a 100-Place trial costs $0 within the caps. Technically the best-known rating and review-count signal, but its storage and derived-content terms are the real obstacle; fine as a local-only experiment, needs legal review before publishing. Coverage of Minsk is unproven. |

## 1. Fields and SKUs

Source: https://developers.google.com/maps/documentation/places/web-service/data-fields (undated), https://developers.google.com/maps/documentation/places/web-service/place-details (undated), text-search and nearby-search pages (undated).

| Field | Place Details | Text Search | Nearby Search |
|---|---|---|---|
| `id` | Essentials (IDs Only) | Essentials (IDs Only) | Pro |
| `displayName` | Pro | Pro | Pro |
| `location` | Essentials | Pro | Pro |
| `types` | Essentials | Pro | Pro |
| `primaryType`, `googleMapsUri`, `businessStatus` | Pro | Pro | Pro |
| `rating` | Enterprise | Enterprise | Enterprise |
| `userRatingCount` | Enterprise | Enterprise | Enterprise |
| `regularOpeningHours`, `websiteUri`, `priceLevel` | Enterprise | Enterprise | Enterprise |
| `reviews`, `reviewSummary`, `generativeSummary`, `editorialSummary` | Enterprise + Atmosphere | Enterprise + Atmosphere | Enterprise + Atmosphere |

- Popularity-carrying fields: `rating` (average, 1-5) and `userRatingCount` (number of ratings), both Enterprise. `reviews` (individual review text) is Enterprise + Atmosphere and adds cost without adding a count. Nearby Search defaults to `rankPreference=POPULARITY`, but returns only an ordering, not a score.
- "Popular times" / live busyness: not offered. No such field appears in the data-field lists read. Not verified beyond that (the lists were read through a summariser; a final grep of the full field list is advisable).
- A request is billed at the highest SKU among the fields in the mask: "The request is billed at the highest SKU rate among the fields requested." (https://developers.google.com/maps/billing-and-pricing/sku-details/places.md.txt, undated). A field mask is mandatory.
- Where the pages conflict: the text-search/nearby/details pages themselves do not state the mixed-mask rule; only the SKU details page does.

## 2. Price and free caps

Source: https://developers.google.com/maps/billing-and-pricing/pricing and the `.md.txt` copy of it (both undated; the two copies agree). Free caps replaced the $200 credit on 1 March 2025: https://developers.google.com/maps/billing-and-pricing/overview (undated; date is the March 1, 2025 change). Prices are the first tier, 0-100,000 requests per month.

| SKU | Free per month | USD per 1,000 |
|---|---|---|
| Text Search Essentials (IDs Only) | unlimited | no charge |
| Text Search Pro | 5,000 | 32.00 |
| Text Search Enterprise | 1,000 | 35.00 |
| Text Search Enterprise + Atmosphere | 1,000 | 40.00 |
| Nearby Search Pro | 5,000 | 32.00 |
| Nearby Search Enterprise | 1,000 | 35.00 |
| Nearby Search Enterprise + Atmosphere | 1,000 | 40.00 |
| Place Details Essentials (IDs Only) | unlimited | no charge |
| Place Details Essentials | 10,000 | 5.00 |
| Place Details Pro | 5,000 | 17.00 |
| Place Details Enterprise | 1,000 | 20.00 |
| Place Details Enterprise + Atmosphere | 1,000 | 25.00 |

Caps apply per SKU, reset on the 1st of the month at midnight Pacific time, and pay-as-you-go usage is aggregated across all projects of a billing account (overview page). Whether the free cap is pooled per billing account or per project: not verified.

Computation (my arithmetic; N = 700):

(a) One-time find-and-read.
- Option 1, one Text Search call per Place, mask `places.id,places.displayName,places.location,places.rating,places.userRatingCount` (Enterprise): 700 calls. Free: 700 <= 1,000, so $0. Without the cap: 0.7 x $35 = $24.50.
- Option 2, Text Search with IDs only (free) then Place Details Enterprise for rating and count: search $0, details 700 x $20/1000 = $14.00 without the cap, $0 within the 1,000 cap. But with IDs only you cannot check the match by name or position (`displayName` and `location` are Pro: 700 x $32/1000 = $22.40 without the cap, within the 5,000 free cap), so a verified Option 2 costs $36.40 without caps.
- Cheaper: Option 1 (one call, $24.50 vs $36.40 without caps). Both are $0 with the free caps, but Option 2 needs two calls per Place and an unverified match.
- Re-runs or retries: the 1,000 Enterprise cap leaves 300 calls of slack for Text Search Enterprise in the month; the Details Enterprise cap is a separate SKU.

(b) Monthly refresh by Place ID: Place Details, mask `rating,userRatingCount` (Enterprise), 700 calls = $0 within the 1,000 cap; $14.00 if the cap did not apply. Fits with 300 calls of headroom. Caveat: cafes and restaurants as a second group will push the total over 1,000 per month; each extra 1,000 calls costs $20 (e.g. 2,000 Places refreshed monthly = 1,000 free + 1,000 x $0.02 = $20). This is not a problem for the 700 core Places.

Note: the SKU-details page says a Place ID refresh (Place Details, IDs Only) is a no-charge SKU; the Place ID page's wording on whether this is billable was inconsistent in the summary read (see Section 5).

## 3. Account

- Cloud Billing needs a valid payment method on a postpay payments account even at $0 balance; prepaid cards and debit cards that require two-factor authentication are not accepted; email verification; bank accounts need verification of up to 10 days where offered (https://docs.cloud.google.com/billing/docs/how-to/payment-methods, undated). Identity checks are not described on that page.
- Free trial: first-time customers who were never paying users of Google Cloud, Google Maps Platform or Firebase; payment method required; temporary authorisation hold of $0.00-$1.00; $300 credit for 90 days (https://docs.cloud.google.com/free/docs/free-cloud-features, undated). Whether the trial credit covers Maps Platform: not verified (the page lists Maps free caps as a separate offer). The free caps work without the trial.
- Poland: PLN billing by credit/debit card is listed in the currency table (https://docs.cloud.google.com/billing/docs/resources/currency, undated). Poland is an EEA country; since 8 July 2025 projects of billing accounts with an EEA address (and new projects) fall under the EEA Terms of Service (https://developers.google.com/maps/comms/eea/faq, effective 8 July 2025). Under it, per the FAQ, the "no use with non-Google maps", "no re-creating Google features" and "no embedded vehicle" restrictions are removed, but Places API content "may no longer be displayed with any map, including a Google Map" (use Places UI Kit instead). Caching rules under the EEA terms: not addressed by the FAQ; not verified. This is relevant to Promenade's map display, not to the local experiment.
- Belarus:
  - Maps Prohibited Territories, last modified 21 March 2022: China, Crimea, Cuba, Donetsk People's Republic, Iran, Luhansk People's Republic, North Korea, Syria, Vietnam. Belarus is not listed (https://cloud.google.com/maps-platform/terms/maps-prohibited-territories). The clause concerns distributing or marketing a Customer Application in such a territory (Maps Platform Terms, last modified 26 August 2026, https://cloud.google.com/maps-platform/terms).
  - Belarus is not in the Cloud Billing currency table, which says an unlisted country "might indicate that your country or region's currency is not supported" and charges may be in USD (currency page above).
  - Maps coverage page lists Belarus (BY) for core mapping, geocoding, traffic, driving and walking directions, not for Places data (https://developers.google.com/maps/coverage, undated).
  - In other Google products Belarus is restricted: Google Play billing errors for users in Belarus (https://support.google.com/googleplay/android-developer/answer/11950272, undated); Google Ads stopped accepting bank transfers from Belarus-based banks from January 2025 (https://support.google.com/google-ads/answer/1704418, undated; seen through a search result summary). A third-party blog (low reliability, https://yeezypay.io/blog/belarus-google-ads-restrictions-2026-what-changed) says an October 2025 EU package affects Belarusian payment instruments; not verified.
  - I found no official Google page saying Google Cloud / Maps billing is or is not available for a Belarusian person or card. Not verified. There is no published "supported countries" list for Cloud Billing found; the closest is the currency table and the payment-options tool it points to (not opened). The Polish account is the lower-risk route.

## 4. Coverage of Minsk

No official statement, study or comparison of how well Google Maps covers Minsk sights with ratings and review counts was found. A search turned up only travel-list sites and Yandex Maps pages, which say nothing about Google's coverage. The Google coverage page lists Belarus for core features only and has no Places or reviews row. Any coverage figure would be [STAT NEEDED: source]; only the 100-Place trial in Section 7 can answer it.

## 5. Matching to OpenStreetMap objects and Wikidata items

Endpoint for one Place by name and coordinates: Text Search (New), `POST https://places.googleapis.com/v1/places:searchText` (https://developers.google.com/maps/documentation/places/web-service/text-search, undated).
- `textQuery`: name, plus "Minsk" or similar (an explicit location in the query overrides `locationBias`).
- `locationBias`: circle (center, radius 0-50,000 m) or rectangle. Results outside can still appear. Cannot be combined with `locationRestriction`.
- `locationRestriction`: rectangle only, for categorical queries; hard filter. Cannot be combined with `locationBias`.
- `includedType`: one type from Table A; `strictTypeFiltering=true` returns only that type.
- `languageCode`: default `en`; invalid code gives INVALID_ARGUMENT. Whether `be` is accepted for Places responses: not verified; `ru` is expected to work, check in the trial.
- `regionCode`: two-letter CLDR code (`BY`), no default; can bias results.
- `pageSize` 1-20 (use a small value; fewer candidates to compare); `rankPreference` only for categorical queries.
- Matching to our objects is done on our side: compare returned `displayName` and `location` to the OSM/Wikidata name and coordinates.

Nearby Search (New): `locationRestriction` is a mandatory circle (up to 50,000 m); `includedTypes` up to 50; `maxResultCount` 1-20; `rankPreference` POPULARITY (default) or DISTANCE. It has no name parameter, so it is not suited to matching one named Place (https://developers.google.com/maps/documentation/places/web-service/nearby-search, undated). It could list candidates around a point; Pro SKU just for the `id`.

Place Details (New): `GET .../v1/places/PLACE_ID`, with `languageCode`, `regionCode`; accepts only a Place ID (it lists Text Search, Nearby, Geocoding, Routes, Address Validation and Autocomplete as ID sources). It does not mention CIDs.

Wikidata P3749 and OSM:
- P3749 is "Google Maps Customer ID" (CID): a 14-20 digit number, formatter `https://www.google.com/maps?cid=$1`, marked "sometimes changes"; the property page does not say how a CID relates to a Place ID (https://www.wikidata.org/wiki/Property:P3749, undated).
- No documented way to turn a CID into a Place ID, and no documented request parameter that takes a CID. Not verified whether the Maps Experience Resolution API (`resolveMapsUrls`, listed in the SKU details page under Text Search Essentials IDs Only, "billed at no charge") accepts a `?cid=` URL; this is a lead to test. Source: https://developers.google.com/maps/billing-and-pricing/sku-details/places.md.txt (undated).
- No OpenStreetMap tag for Google Place IDs is documented by Google; using one: not verified.
- So the P3749 and OSM routes cannot be relied on; matching is by name and location through Text Search, with P3749 usable only as a cross-check outside the API (the CID URL).

Place ID stability and refresh (https://developers.google.com/maps/documentation/places/web-service/place-id, undated):
- IDs "may change over time" and one place can have several IDs; the page gives no fixed lifetime.
- Refresh an ID if it is older than 12 months, with a Place Details request asking only for the ID field.
- `NOT_FOUND` means the ID is obsolete (closed, moved, or reassigned); `INVALID_REQUEST` means a malformed ID. Store the original request so it can be re-issued; a reissued request is billed at its SKU. Some ID kinds (inferred address ranges, route segments, intersections, subpremise addresses) are more likely to return NOT_FOUND. Moved places expose `movedPlaceId` (an IDs Only field).
- Conflict: the page's statement that the refresh is free versus its mention of a billable "Essentials (IDs Only)" SKU; the pricing page shows that SKU with no price and an unlimited free cap, so it is effectively free. Not verified in a bill.

## 6. Terms (one line each)

Sources: Service Specific Terms, last modified 24 November 2026 (https://cloud.google.com/maps-platform/terms/maps-service-terms); Maps Platform Terms, last modified 26 August 2026 (https://cloud.google.com/maps-platform/terms); policies page https://developers.google.com/maps/documentation/places/web-service/policies (undated).
- Place IDs: may be cached; Place IDs are exempt from the caching restriction and may be stored indefinitely (Service Terms section 3 "Google ID Caching"; policies page).
- Lat/lng: "temporarily cache latitude and longitude values from the Places API for up to 30 consecutive calendar days", then delete (Service Terms 15.3).
- Rating, userRatingCount: no express permission to cache is given anywhere read; the Terms say Customer "will not cache Google Maps Content except as expressly permitted" and forbid to "pre-fetch, index, store ... places information" outside the services and to "copy and save business names, addresses, or user reviews" (Maps Platform Terms, No Caching and No Scraping). Reading this literally, storing ratings is not permitted at all, even for 30 days. Needs legal confirmation.
- Attribution: show Google-provided attribution unmodified; use the Google Maps logo or text "Google Maps", visually separated from other content; review and photo author attribution and `googleMapsUri` link (Terms; policies page).
- Combining with other data: "No Creating Content From Google Maps Content", for example Places lat/lng as input to point-in-polygon analysis; also, do not mix with other content in a way that obscures attribution. Whether a composite popularity score that includes a rating counts as content created from Google content: a risk to put to legal; not verified.
- Non-Google maps: standard terms forbid using Places content in conjunction with a non-Google map (Service Terms 15.2; Maps Platform Terms "No Use With Non-Google Maps": do not "display or use Places content on a non-Google Map"). EEA-billed projects: that clause is removed but Places API content may not be shown on any map (EEA FAQ, 8 July 2025). A Promenade map that is not Google's therefore conflicts with the standard terms.
- Other: no use with listings or directory services or to augment an advertising product (Core Services restriction; whether Places counts as a Core Service: not verified).
- The local-only use is accepted by the owner; before publishing, the above means buying rights (Google offers no storage licence in these terms; contact sales) or showing Google content live only.

## 7. Not verified and how to check with a key on 100 Places

Cost of the trial: 100 Text Search Enterprise calls = $0 (cap 1,000), worst case $3.50; plus 100 Place Details Enterprise calls = $0 (cap 1,000), worst case $2.00. Total worst case about $5.50 without any free usage, far below the $20 budget. The account needs a Polish card (a $0-1 hold).

Choose a stratified sample of 100 (for example 60 sights/museums/parks by Wikidata pageview tertile, 20 heritage-listed, 20 cafes/restaurants). One Text Search call each with the mask in Section 2, `regionCode=BY`, a 300 m `locationBias`, `includedType` where we know it, `pageSize=3`. Measure:
1. Match rate: share where the top hit is the right Place (our name and distance within, say, 100 m, checked by a human on a subset).
2. Coverage: share with `rating` and with `userRatingCount` present; the distribution of counts (median, share under 10 ratings); by category.
3. Language: results with `languageCode` be, ru, en: accepted or an error? Is `displayName` returned in the requested language or in the local one?
4. Signal value: rank correlation of `userRatingCount` with Wikidata pageviews for the sample, and the number of Places where Google is the only available signal.
5. Matching extras: whether `googleMapsUri` contains a CID, and whether that CID equals Wikidata P3749 for items that have it; whether `resolveMapsUrls` accepts a `?cid=` URL (free SKU).
6. Place ID stability: re-run the 100 Details calls after a week or a month; count NOT_FOUND or changed IDs. Check `movedPlaceId` handling.
7. Billing: after the run, confirm in the billing report that the free caps took effect (SKU names, $0 invoice) and whether caps are per billing account or per project.
8. Account: confirm that a Polish-card account is created without extra identity checks. (Belarus account: do not test with the owner's money; if wanted, ask Google Cloud support in writing.)
