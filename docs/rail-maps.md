# Geographic rail maps

Metro and Cercanías each have their own compact map below the current station. It starts folded on **every** visit. Opening it loads only that board's bundled geometry and the common, admin-selected Leaflet engine (2.0 beta or 1.9.4 fallback). The Metro and Cercanías maps load the other station catalogue as a subdued reference layer; the bus map shows both. No other network's geometry or live board is fetched. Station names appear only at street zoom (15 and above). The ordinary board, search and nearest-station selector remain independent. OpenStreetMap raster tiles are fetched only while viewing the map, as on Bus. The published service worker explicitly excludes this lazy asset directory from shell prefetch, including fingerprinted paths.

The initial view falls back to the board's station until a fresh location fix arrives. The line chips highlight and frame a single route, so shared corridors can be inspected line by line; “All lines” frames the network. Dot colors identify transfers. Click or focus a station and press Enter to select it in the board and fold the map. The two lower-left tools center on the selected station or the device's position; when permitted, geolocation updates the blue dot while the map is open and visible, centering only on the first fix or on demand. Panning is never overridden by later fixes. Closing the map or hiding the tab stops GPS and clears the marker; reopening starts a fresh watch. The position never changes the selected station. A geometry, engine or tile error must not block live arrivals.

## Sources and refresh

- Metro: **[Powered by CRTM](https://www.crtm.es/)** — [LDA terms](https://www.crtm.es/licencia-de-uso/). Andén has adapted the track sections from the [Metro](https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/M4_Red/FeatureServer/4) and [Metro Ligero](https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/M10_Red/FeatureServer/4) geographic polyline layers. Both directions and split itineraries are retained, including the circular lines and split L7/L9/L10. Covers the 16 lines in the station board: L1–L12, Ramal and ML1–ML3. ML4 is the separate Parla tram, not a station board in this app. Snapshot: 2026-12-14.
- Cercanías Madrid: [Renfe Data, Horarios Cercanías](https://data.renfe.com/es/dataset/horarios-cercanias), **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**. Filtered original national GTFS shape sequences, simplified by Andén; source member date: 2026-12-23. 13 Madrid labels, including distinct C4/C4a/C4b and C8/C8a/C8b paths; includes the mountain C9 alignment Cercedilla–Puerto de Navacerrada–Cotos. The station-to-route consistency validation uses all 95 Madrid board stations. The routes depict track geography, **not** current train operation or engineering closures; those belong to the separate service status/arrivals.
- The display palette is the same one used for line badges, with operator colors from the current station catalogue when provided. The map footer links to the source and licence and retains the snapshot date. The OSM attribution in the map is separate.

Geometry is intentionally a **reviewed release snapshot**, not recalculated daily or per visit. Station pins still use the board's normal station catalogue. To refresh, run the Metro builder and the Renfe builder with a fresh original [ZIP](https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip), inspect route/branch/color and station coverage, run tests, and commit the regenerated modules alongside updated source dates. Regeneration is not needed to build or deploy the app.

```sh
python scripts/build_rail_geometry.py --output public/rail-map/metro-geometry.mjs --save-raw /tmp/crtm-map
python scripts/build_rail_geometry.py --input-dir /tmp/crtm-map --output public/rail-map/metro-geometry.mjs --check
python scripts/build_renfe_geometry.py --zip /path/to/fomento_transit.zip
node --test test_rail_map.mjs
```
