# Combined bus hubs

These are curated virtual boarding hubs, not replacements for the physical CRTM stop IDs.
Membership is a reviewed list of GIS IDs from our checked-in CRTM M6/M8 catalogue; names, coordinates, route evidence and exact public stop numbers come from that catalogue, not fabricated examples. Only existing members with routes and unique (network, printed code) are included. Missing members are not queried; a hub needs at least two valid members. A single ordinary stop or nearby pair is NOT grouped just for being close. The metro/hospital site and Doce de Octubre railway access are distinct because their boarding points are separated.

The municipal [interchange directory](https://www.madrid.es/portales/munimadrid/es/Inicio/Movilidad-y-transportes/Direcciones-y-telefonos/Intercambiadores-de-transporte/?page=0&vgnextchannel=262f8fb9458fe410VgnVCM1000000b205a0aRCRD&vgnextfmt=default&vgnextoid=4e47c7130b91f010VgnVCM2000000c205a0aRCRD) and [CRTM intermodality](https://crtm.es/tu-transporte-publico/intermodalidad/) establish the principal interchanges. [Pavones](https://www.crtm.es/tu-transporte-publico/metro/estaciones/4_178) includes the adjacent temporarily shifted interurban boarding bays documented in the [CRTM Conde de Casal works plan](https://www.crtm.es/obras-intercambiador-conde-de-casal-plan-de-movilidad). The railway [Doce de Octubre station](https://transparencia.crtm.es/tu-transporte-publico/cercanias-renfe/estaciones/5_26) is distinct from the metro station. Cibeles and the other terminal clusters are identified by their catalogue names and actual route sets. Review the catalogue and official terminal plans when a future network update changes membership, particularly Pavones and Méndez Álvaro.

All individual stop numbers remain searchable; map and nearby selector show one hub. A direct individual stop URL still resolves to its exact post. A hub board fetches its member boards only when selected, at most three at once, uses existing server cache, rate limits and provider fallbacks. Partial success is explicit; rows preserve network, boarding-point number and source. Selecting a boarding point opens its individual board. No cross-post deduplication guesses that two predictions are the same bus. The same hub URL can be shared or saved. The group auto-refresh delay is 45 seconds after completion, ordinary boards remain 30 seconds.

## Initial catalogue (24 hubs)

| Hub | EMT posts | Regional posts | Distinct network/line combinations | Printed boarding-point numbers by network |
|---|---:|---:|---:|---|
| Hospital 12 de Octubre (Metro) | 6 | 2 | 25 | EMT: 2872, 5721, 1132, 5378, 5380, 5379; Regional: 1132, 5380 |
| Doce de Octubre (Cercanías) | 3 | 0 | 3 | EMT: 51254, 51252, 51251 |
| Pavones | 7 | 8 | 14 | EMT: 3031, 3027, 3042, 3029, 3035, 3030, 4422; Regional: 3027, 3029, 50061, 50062, 50063, 50064, 50066, 50070 |
| Legazpi | 10 | 7 | 37 | EMT: 1425, 1124, 3201, 5128, 3644, 2916, 1125, 1170, 1171, 3858; Regional: 07627, 11729, 16735, 16736, 3201, 2916, 3858 |
| Estación de Atocha | 11 | 6 | 33 | EMT: 5717, 5705, 5706, 5707, 5708, 5709, 5710, 1401, 5853, 50011, 1166; Regional: 5705, 5706, 5707, 5708, 50011, 50010 |
| Aluche | 8 | 2 | 25 | EMT: 5065, 5064, 5686, 5685, 575, 658, 659, 3210; Regional: 08380, 10866 |
| Plaza de Castilla | 12 | 3 | 55 | EMT: 5602, 5603, 5604, 5605, 5606, 5607, 5608, 5609, 5610, 5611, 5612, 5722; Regional: 17470, 17472, 18074 |
| Moncloa | 8 | 6 | 82 | EMT: 5597, 5575, 740, 4816, 11980, 3688, 2419, 6003; Regional: 17480, 06002, 740, 11980, 2419, 06003 |
| Avenida de América | 9 | 3 | 37 | EMT: 4244, 4245, 4246, 4247, 5788, 1280, 789, 788, 5857; Regional: 12477, 1279, 1280 |
| Plaza Elíptica | 12 | 6 | 52 | EMT: 3906, 2543, 2430, 5050, 2596, 3929, 3903, 19224, 2431, 5051, 3136, 3135; Regional: 17041, 17042, 07622, 2543, 3929, 19224 |
| Príncipe Pío | 7 | 6 | 44 | EMT: 603, 604, 2296, 857, 3907, 4070, 8372; Regional: 17051, 16342, 17052, 857, 08372, 4070 |
| Canillejas | 9 | 4 | 41 | EMT: 5713, 5714, 5715, 4592, 5617, 1293, 1292, 3533, 2956; Regional: 4593, 18095, 5617, 07313 |
| Ciudad Lineal | 4 | 1 | 14 | EMT: 1199, 2977, 239, 5458; Regional: 07077 |
| Alsacia | 8 | 3 | 10 | EMT: 4398, 4588, 5746, 5747, 4230, 4655, 4847, 4635; Regional: 4230, 5747, 18510 |
| Cuatro Caminos | 10 | 0 | 14 | EMT: 4494, 1890, 1566, 3219, 2482, 4966, 1940, 4284, 2481, 2480 |
| Felipe II — Goya | 13 | 0 | 18 | EMT: 2153, 5034, 5091, 5093, 5092, 755, 754, 753, 5075, 5002, 5298, 2215, 2216 |
| Plaza de Cibeles | 11 | 0 | 47 | EMT: 69, 70, 5442, 74, 3729, 72, 73, 71, 3655, 5727, 5443 |
| Colonia Jardín | 2 | 2 | 16 | EMT: 4302, 5325; Regional: 08409, 08410 |
| Villaverde Bajo–Cruce | 2 | 4 | 24 | EMT: 3880, 1790; Regional: 16729, 16730, 16732, 1790 |
| Estación de Pitis | 3 | 0 | 4 | EMT: 4282, 4734, 4703 |
| Méndez Álvaro – Estación Sur | 4 | 6 | 31 | EMT: 2917, 2921, 4324, 92; Regional: 06165, 50056, 50057, 50058, 50059, 50060 |
| Estación de Chamartín | 2 | 4 | 4 | EMT: 2788, 51249; Regional: 2788, 50079, 50080, 51308 |
| Móstoles Central | 0 | 6 | 22 | Regional: 08605, 17099, 19274, 19275, 21450, 21451 |
| Torrejón de Ardoz – Plaza de España | 0 | 5 | 7 | Regional: 07430, 15082, 15084, 15442, 20266 |
