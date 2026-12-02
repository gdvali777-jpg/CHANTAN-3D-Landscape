# Chantan site

Source file: `Marketing & Sales / 12_Master Plan / 2025.07.18_შანტანის გენ-გეგმა.pdf` (SharePoint).

The plan shows the plot on the south side of Slava Metreveli Street, east of Vladimir Mayakovsky Street, with Mushtaidi Garden across Mayakovsky St and Dinamo Arena to the south-east. The 18-storey block sits on the Mayakovsky corner, the 8-storey wing along Metreveli St, and the yard (padel court, about 2000 m² of green) to the south-east. The plan is drawn with the streets square to the page; in reality Metreveli St runs at a bearing of about 66°.

The model uses the OpenStreetMap plot:

- Origin: centroid of OSM way 1292122978 (`landuse=construction`) at 41.72346788, 44.78746119.
- Both towers are turned 23.9° (`towers[].rot`), so their long faces follow Metreveli St.
- The floor plate is drawn from the public biograpi.ge floor drawings (`scripts/build-chantan-data.py`), projected from their axonometric view onto plan axes, scaled by the published apartment areas and fitted to the plot's 72 m north edge less 1 m at each end. Block A's footprint is the hull of its apartments, block B's the hull of the wing; the ground floor is the union of the two.
- Floor levels: floor 2 at 5.10 m, 3.30 m a floor; block A's roof follows the 64.83 m structural height on the info card, block B stops after floor 8.

## Overpass query (2 Dec 2026)

```
[out:json][timeout:120];
(
  nwr(around:720,41.7235,44.7873)[building];
  nwr(around:720,41.7235,44.7873)[highway];
  nwr(around:720,41.7235,44.7873)[leisure];
  nwr(around:720,41.7235,44.7873)[landuse];
  nwr(around:720,41.7235,44.7873)[natural];
  nwr(around:720,41.7235,44.7873)[amenity];
  nwr(around:720,41.7235,44.7873)[railway];
  nwr(around:720,41.7235,44.7873)[public_transport];
  nwr(around:720,41.7235,44.7873)[shop];
  nwr(around:720,41.7235,44.7873)[waterway];
);
out body geom;
```

Surroundings are © OpenStreetMap contributors (ODbL).
