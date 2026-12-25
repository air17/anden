# Combined bus hubs

These are curated virtual boarding hubs, not replacements for the physical CRTM stop IDs.
Membership starts from a reviewed list of GIS IDs from our checked-in CRTM M6/M8 catalogue; names, coordinates, route evidence and exact public stop numbers come from that catalogue, not fabricated examples. Every named hub keeps **at most ten** nearest boarding points (including complete directional groups where appropriate), ranked from the medoid of reviewed points. Points farther than 200 m from that medoid are left outside, as are overflow groups. Missing members are not queried; a named hub needs at least two valid unique boards. Excluded boarding points remain reachable individually or in a nearby directional group. The metro/hospital site and Doce de Octubre railway access are distinct because their boarding points are separated.

The municipal [interchange directory](https://www.madrid.es/portales/munimadrid/es/Inicio/Movilidad-y-transportes/Direcciones-y-telefonos/Intercambiadores-de-transporte/?page=0&vgnextchannel=262f8fb9458fe410VgnVCM1000000b205a0aRCRD&vgnextfmt=default&vgnextoid=4e47c7130b91f010VgnVCM2000000c205a0aRCRD) and [CRTM intermodality](https://crtm.es/tu-transporte-publico/intermodalidad/) establish the principal interchanges. [Pavones](https://www.crtm.es/tu-transporte-publico/metro/estaciones/4_178) includes the adjacent temporarily shifted interurban boarding bays documented in the [CRTM Conde de Casal works plan](https://www.crtm.es/obras-intercambiador-conde-de-casal-plan-de-movilidad). The railway [Doce de Octubre station](https://transparencia.crtm.es/tu-transporte-publico/cercanias-renfe/estaciones/5_26) is distinct from the metro station. Cibeles and the other terminal clusters are identified by their catalogue names and actual route sets. Review the catalogue and official terminal plans when a future network update changes membership, particularly Pavones and Méndez Álvaro.

All individual stop numbers remain searchable; map and nearby selector show one hub. A direct individual stop URL still resolves to its exact post, with a direct link back to its group. On a combined board every arrival without confirmed real-time data has a crossed-signal mark (including CRTM rows on either network; a vehicle ID is not proof of GPS measurement). A hub board fetches its member boards only when selected, at most three at once, uses existing server cache, rate limits and provider fallbacks. Partial success is explicit; rows preserve network, boarding-point number and source. Selecting a boarding point opens its individual board. No cross-post deduplication guesses that two predictions are the same bus. The same hub URL can be shared or saved. The group auto-refresh delay is 45 seconds after completion, ordinary boards remain 30 seconds.

## Directional microgroups

The catalogue builder in `scripts/build_bus_catalogue.py` sorts each CRTM itinerary by NUMEROORDEN and computes the geographic outgoing azimuth to its following stop. An arrow is stored only when each outgoing bearing is within approximately 33° of the circular mean (cosine > 0.84). A null bearing is not guessed. The runtime groups stops only when **every pair** is within 10 metres and their shortest circular angle difference is at most 30°. This is a deterministic spatial-grid/complete-link grouping, not a chained radius: A close to B and B close to C does not merge A and C if they are too far apart or disagree. The group arrow is the mean of known headings. Ordinary physical stop IDs, codes and source-specific boards remain available.

Current catalogue: 186 additional directional groups covering 372 points; 24 named transport hubs covering 193 points.

## Current named hubs (24)

| Hub | EMT posts | Regional posts | Distinct network/line combinations | Printed boarding-point numbers by network |
|---|---:|---:|---:|---|
| Hospital 12 de Octubre (Metro) | 6 | 2 | 25 | EMT: 1132, 5721, 5380, 2872, 5378, 5379; Regional: 1132, 5380 |
| Doce de Octubre (Cercanías) | 3 | 0 | 3 | EMT: 51254, 51252, 51251 |
| Pavones | 7 | 3 | 9 | EMT: 3027, 3029, 4422, 3030, 3031, 3035, 3042; Regional: 3027, 3029, 50066 |
| Legazpi | 6 | 4 | 18 | EMT: 5128, 2916, 3201, 3644, 1425, 1171; Regional: 2916, 3201, 11729, 07627 |
| Estación de Atocha | 6 | 4 | 15 | EMT: 5708, 5707, 5709, 5706, 5705, 5710; Regional: 5708, 5707, 5706, 5705 |
| Aluche | 8 | 2 | 25 | EMT: 659, 5686, 5685, 658, 5065, 5064, 575, 3210; Regional: 08380, 10866 |
| Plaza de Castilla | 9 | 1 | 40 | EMT: 5611, 5605, 5606, 5612, 5607, 5604, 5608, 5603, 5722; Regional: 18074 |
| Moncloa | 5 | 5 | 60 | EMT: 11980, 3688, 740, 2419, 4816; Regional: 11980, 06002, 740, 2419, 06003 |
| Avenida de América | 7 | 3 | 29 | EMT: 4244, 4245, 1280, 4246, 5788, 4247, 5857; Regional: 1280, 12477, 1279 |
| Plaza Elíptica | 6 | 4 | 46 | EMT: 3929, 3906, 19224, 5051, 3903, 3135; Regional: 3929, 17042, 19224, 17041 |
| Príncipe Pío | 4 | 6 | 41 | EMT: 2296, 857, 8372, 4070; Regional: 16342, 857, 17051, 17052, 08372, 4070 |
| Canillejas | 7 | 3 | 37 | EMT: 5617, 5714, 5715, 4592, 5713, 3533, 2956; Regional: 18095, 5617, 4593 |
| Ciudad Lineal | 4 | 1 | 14 | EMT: 239, 5458, 2977, 1199; Regional: 07077 |
| Alsacia | 7 | 3 | 10 | EMT: 5747, 4398, 5746, 4588, 4635, 4655, 4230; Regional: 5747, 18510, 4230 |
| Cuatro Caminos | 10 | 0 | 14 | EMT: 1566, 2482, 3219, 4284, 2481, 4966, 2480, 4494, 1890, 1940 |
| Felipe II — Goya | 10 | 0 | 17 | EMT: 2153, 5034, 5092, 5093, 5091, 755, 5298, 754, 2215, 5075 |
| Plaza de Cibeles | 10 | 0 | 46 | EMT: 70, 3729, 5442, 74, 3655, 5443, 71, 5727, 69, 72 |
| Colonia Jardín | 2 | 2 | 16 | EMT: 5325, 4302; Regional: 08410, 08409 |
| Villaverde Bajo–Cruce | 2 | 4 | 24 | EMT: 3880, 1790; Regional: 16730, 16732, 16729, 1790 |
| Estación de Pitis | 3 | 0 | 4 | EMT: 4703, 4282, 4734 |
| Méndez Álvaro – Estación Sur | 3 | 6 | 31 | EMT: 4324, 92, 2921; Regional: 50058, 50057, 50059, 50060, 50056, 06165 |
| Estación de Chamartín | 1 | 3 | 4 | EMT: 51249; Regional: 50080, 50079, 51308 |
| Móstoles Central | 0 | 6 | 22 | Regional: 19274, 19275, 21450, 17099, 21451, 08605 |
| Torrejón de Ardoz – Plaza de España | 0 | 5 | 7 | Regional: 15084, 20266, 15442, 15082, 07430 |
