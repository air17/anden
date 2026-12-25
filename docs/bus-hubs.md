# Combined bus hubs

Only Estación de Atocha retains its curated virtual interchange with ten physical boarding points in different directions. Its existing membership is unchanged. The other 23 named interchanges have been retired: their reviewed CRTM GIS IDs identify a footprint for directional grouping, not a combined timetable. Previously shared named-hub URLs show a picker of the new distinct boards. Names, coordinates, route evidence and exact public stop numbers come from the checked-in CRTM catalogue. Former interchange names remain searchable.

All individual stop numbers remain searchable; map and nearby selector show one marker per directional group (or physical post). A direct individual stop URL still resolves to its exact post, with a direct link back to its group. On a combined board every arrival without confirmed real-time data has a crossed-signal mark (EMT CRTM fallback is unconfirmed; regional CRTM is treated as real-time by product policy unless explicitly marked otherwise). A hub board fetches its member boards only when selected, at most three at once, uses existing server cache, rate limits and provider fallbacks. Partial success is explicit; rows preserve network, boarding-point number and source. Selecting a boarding point opens its individual board. No cross-post deduplication guesses that two predictions are the same bus. The same hub URL can be shared or saved. The group auto-refresh delay is 45 seconds after completion, ordinary boards remain 30 seconds.

## Directional microgroups

The catalogue builder in `scripts/build_bus_catalogue.py` sorts each CRTM itinerary by NUMEROORDEN and computes the geographic outgoing azimuth to its following stop. An arrow is stored only when each outgoing bearing is within approximately 33° of the circular mean (cosine > 0.84). A null bearing is not guessed. The runtime groups stops only when **every pair** is within 10 metres (15 metres if both posts belong to the same former interchange footprint) and their shortest circular angle difference is at most 30°. This is a deterministic spatial-grid/complete-link grouping, not a chained radius: A close to B and B close to C does not merge A and C if they are too far apart or disagree. The group arrow is the mean of known headings. Ordinary physical stop IDs, codes and source-specific boards remain available.

Current catalogue: 197 directional groups covering 395 points, plus Atocha's unchanged 10-point group. Outside Atocha there are 13,277 independent posts, 196 two-post groups and one three-post group. The Hospital 12 de Octubre southbound group has three posts (EMT 1132, EMT 5721 and regional 1132); northbound EMT 5380 is separate. Unknown bearings are not grouped.

## Preserved Atocha interchange

EMT: 5708, 5707, 5709, 5706, 5705, 5710. Regional: 5708, 5707, 5706, 5705. The original catalogue selection, group identifier, exact post links and board behavior remain unchanged.
