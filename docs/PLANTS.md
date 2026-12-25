# Sizes of real installations

How many mirrors real solar concentrators have, to choose test scenes and size
the editor (issue [#92](https://github.com/eguillot/solstice-gui/issues/92)).
A selection, not a complete list: large, small and well-documented installations of
each kind.

**How to read it**

- An empty cell means that the source does not say. Nothing is filled in by guess.
- **Facets** are the separate mirrors of a heliostat. "Facets in all" is computed
  here: heliostats × facets.
- **†**: seen only in the extract of a search engine, not in the document itself.
- Power is electrical, except for the furnaces.
- The databases date from 2023: some plants have started or stopped since.

## In short

| Kind | Largest in this page | Number of mirrors |
|---|---|---|
| Tower | Shouhang Dunhuang II | 424,235 facets on 12,121 heliostats |
| Tower, most heliostats | Ivanpah, three towers | 347,000 facets on 173,500 heliostats |
| Parabolic trough | Solana | 3,232 collectors of 10 modules |
| Linear Fresnel | eLLO, the largest whose mirrors are counted | 95,200 † |
| Solar furnace | Odeillo | 11,340 facets on 63 heliostats, then 9,500 on the concentrator |

What it means for a scene:

- **The number of facets matters as much as the number of heliostats.** Noor III has
  23 times fewer heliostats than Ivanpah, and more facets.
- **A trough or Fresnel field has far fewer moving parts**, but long ones: a trough
  module is one `parabolic-cylinder` (`docs/solstice-format.md`).
- **A furnace reflects twice**: flat heliostats, then a fixed concentrator.

The examples of the app are listed in the [README](../README.md): `solar-tower.yaml` has
393 heliostats of one mirror, `microsolr.yaml` the three trough modules of MICROSOL-R.

## Tower plants

### Commercial

| Plant | Country | Year | MW | Heliostats | Area of each (m²) | Facets on each | Facets in all | Tower (m) |
|---|---|---|---|---|---|---|---|---|
| [PS10](https://www.heliocon.org/plants/Planta_Solar_10.html) | Spain | 2007 | 11 | 624 | 120 | 4 × 7 | 17,472 | 115 |
| [PS20](https://www.heliocon.org/plants/Planta_Solar_20.html) | Spain | 2009 | 20 | 1,255 | 120 | 4 × 7 | 35,140 | 165 |
| [Gemasolar](https://www.heliocon.org/plants/gemasolar_thermosolar.html) | Spain | 2011 | 20 | 2,650 | 120 | 7 × 5 | 92,750 | 140 |
| [Khi Solar One](https://www.heliocon.org/plants/Khi_Solar_One.html) | South Africa | 2016 | 50 | 4,120 | 140 | 4 × 8 | 131,840 | 200 |
| [Luneng Haixi](https://www.heliocon.org/plants/luneng_haixi.html) | China | 2019 | 50 | 4,400 | 138 | 4 × 8 | 140,800 | 188 |
| [Noor III](https://www.heliocon.org/plants/noor.html) | Morocco | 2018 | 150 | 7,400 | 178.5 | 9 × 6 | 399,600 | 250 |
| [Crescent Dunes](https://www.heliocon.org/plants/Crescent_Dunes_Solar_Energy.html) | United States | 2015 | 110 | 10,347 | 115.7 | 7 × 5 | 362,145 | 195 |
| [Cerro Dominador](https://www.heliocon.org/plants/atacamaI_CD.html) | Chile | 2021 | 110 | 10,600 | 140 | 4 × 8 | 339,200 | 243 |
| [Shouhang Dunhuang II](https://www.heliocon.org/plants/Shouhang_Dunhuang_Phase_II.html) | China | 2018 | 100 | 12,121 | 115.7 | 7 × 5 | 424,235 | 263 |
| [CEEC Hami](https://www.heliocon.org/plants/ceec_hami.html) | China | 2019 | 50 | 14,000 | 48.5 |  |  | 220 |
| [SUPCON Delingha 10](https://www.heliocon.org/plants/SUPCON_Delingha_10.html) | China | 2013 | 10 | 22,500 | 1.92 | 1 × 1 | 22,500 | 80 |
| [Power China Gonghe](https://www.heliocon.org/plants/Power_China_Qinghai_Gonghe.html) | China | 2019 | 50 | 25,795 | 20 | 2 × 2 | 103,180 | 210 |
| [SUPCON Delingha 50](https://www.heliocon.org/plants/SUPCON_Delingha_50.html) | China | 2018 | 50 | 27,135 | 20 | 2 × 2 | 108,540 | 200 |
| [Redstone](https://www.heliocon.org/plants/Redstone.html) | South Africa |  | 100 | 41,260 |  |  |  | 250 |
| [Ashalim B (Megalim)](https://www.heliocon.org/plants/Ashalim_Plot_b_Megalim.html) | Israel | 2019 | 121 | 50,600 | 20.8 | 2 × 2 | 202,400 | 240 |
| [Noor Energy 1, tower](https://www.heliocon.org/plants/Noor_Energy_1.html) | United Arab Emirates | 2022 | 100 | 70,000 |  |  |  | 260 |
| [Ivanpah, three towers](https://www.heliocon.org/plants/Ivanpah_HC-3.html) | United States | 2014 | 377 | 173,500 | 14.05 | 2 × 1 | 347,000 | 140 |

- **Ashalim B: facets to be confirmed.** This page is the only source found. With two
  on each heliostat, as at Ivanpah, the field would have 101,200.
- CEEC Hami: pentagonal heliostats; the number of facets is not given.
- Ivanpah has the heliostats of three fields, one per tower.

### Prototypes, demonstrators and small plants

| Plant | Country | Year | MW | Heliostats | Area of each (m²) | Facets on each | Facets in all | Tower (m) |
|---|---|---|---|---|---|---|---|---|
| [Badaling Dahan](https://www.heliocon.org/plants/Badaling_Dahan.html) | China | 2012 | 1 | 100 | 100 | 8 × 8 | 6,400 | 118 |
| [Thémis](#themis), as built | France | 1983 | 2 | 201 | 54.07 | 9 | 1,809 | 101.5 |
| [NSTTF, Sandia](https://www.heliocon.org/plants/National_Solar_Thermal_Test_Facility.html) | United States | 1976 | 5 | 218 | 37 | 5 × 5 | 5,450 | 63 |
| [Solar One](https://www.heliocon.org/plants/Solar_One.html) | United States | 1982 | 10 | 1,818 | 40 |  |  | 90 |
| [Jülich](https://www.heliocon.org/plants/Julich_Solar_Tower.html) | Germany | 2008 | 1.5 | 2,153 | 8 | 2 × 2 | 8,612 | 60 |
| [Jemalong](https://www.heliocon.org/plants/Jemalong_Solar_Thermal_Station.html) | Australia | 2017 | 1.1 | 3,500 | 3.6 | 3 × 1 | 10,500 | 30 |
| [ACME](https://www.heliocon.org/plants/ACME_Solar_Tower.html) | India | 2011 | 2.5 | 14,280 | 1.136 | 1 × 1 | 14,280 | 46 |
| [Sundrop](https://www.heliocon.org/plants/Sundrop_CSP.html) | Australia | 2016 | 1.5 | 23,712 | 2.2 | 1 × 1 | 23,712 | 127 |
| [Sierra SunTower](https://www.heliocon.org/plants/Sierra_Sun_Tower.html) | United States | 2010 | 5 | 24,360 | 1 | 1 × 1 | 24,360 | 55 |

Some are stopped, such as Solar One and Sierra SunTower.

### Themis

At Targasonne (France), near Odeillo. A power plant from 1983 to 1986, then a gamma-ray
observatory; since 2006 PROMES-CNRS runs the tower and part of the field for research
([Wikipedia, in French](<https://fr.wikipedia.org/wiki/Thémis_(centrale_solaire)>)).

| | |
|---|---|
| Heliostats as built | 201 |
| Heliostats today | [107 run by PROMES-CNRS][g26], renovated in 2021 and 2022 (CLÉ-DE-SOL project); 11 modified for astronomy, not usable for concentration; 83 rented by another entity |
| Heliostat | CETHEL III bis, [54.07 m²][g26] of mirrors, so 5,786 m² for the 107 (53.93 and 53.71 m² in the [thesis][h87-2]) |
| Facets of a heliostat | [9 modules][h87-2]: eight of 1.842 × 3.62 m and one of 0.852 × 2.56 m, so 963 for the 107 heliostats |
| Mirrors of a module | six curved glass mirrors of 0.598 × 1.81 m, four of 0.414 × 1.28 m on the small module: [52 for each heliostat][g26], 5,564 for the 107 |
| Focal lengths | As built, [36 values][h87-2] for the heliostats, each within 4 m of the distance to the receiver; 100, 140, 200 or 240 m for the modules. [Today][g26], each heliostat of PROMES-CNRS is adjusted by hand; 9 groups of modules, number to be confirmed |
| Tower | [101.55 m][h87-2], focal point at 86 m, opening of 4 × 4 m tilted by 30° |

The reference is the technical note of PROMES-CNRS, [Guillot 2026][g26] (CC BY 4.0), written
to simulate the field: coordinates of the heliostats, in a file, and dimensioned drawings
of the heliostat and of the tower. The [thesis of F. Hénault (1987), chapter II][h87-2] (in
French) has a plan of the field to scale and the way the modules are curved and adjusted.
[Sánchez-González et al. 2017][sg17] measured the adjustment of one heliostat.

Wikipedia differs: 195 usable heliostats on the French page, and none that works on the
English one. The note is followed here.

[g26]: https://doi.org/10.5281/zenodo.25632549
[h87-2]: eight of 1.842 × 3.62 m and one of 0.852 × 2.56 m, so 963 for the 107 heliostats |
| Mirrors of a module | six curved glass mirrors of 0.598 × 1.81 m, four of 0.414 × 1.28 m on the small module: [52 for each heliostat][g26], 5,564 for the 107 |
| Focal lengths | As built, [36 values][h87-2] for the heliostats, each within 4 m of the distance to the receiver; 100, 140, 200 or 240 m for the modules. [Today][g26], each heliostat of PROMES-CNRS is adjusted by hand; 9 groups of modules, number to be confirmed |
| Tower | [101.55 m][h87-2], focal point at 86 m, opening of 4 × 4 m tilted by 30° |

The [thesis of F. Hénault (1987), chapter II][h87-2] (in French) also has a plan of the
field to scale, with the 201 heliostats numbered. The surveyed coordinates are in a report
that it cites, not in the thesis. [Sánchez-González et al. 2017][sg17] has a dimensioned
drawing of the heliostat.

The English page says that the heliostats no longer work; the French one, more detailed
and more recent on this point, is followed here. The reference document is
[Guillot 2025](https://zenodo.org/records/17151720), a description of the field written
to simulate it. Its access is restricted: it was not read for this page.

[h87-2]: http://francois.henault.free.fr/odeillo/these/chap2.pdf
[sg17]: https://hal.science/hal-03368189v1

## Parabolic trough plants

| Plant | Country | Year | MW | Mirror area (m²) | Loops | Collectors | Modules per collector | Collector |
|---|---|---|---|---|---|---|---|---|
| Solana Generating Station | United States | 2013 | 250 | 2,200,000 | 808 | 3,232 | 10 | E2 |
| Genesis Solar Energy Project | United States | 2014 | 250 | 1,928,320 | 460 | 1,840 |  | SenerTrough |
| Noor II | Morocco | 2018 | 200 | 1,779,900 |  |  |  | SenerTrough2 |
| Mojave Solar Project | United States | 2014 | 280 | 1,559,347 |  |  | 10 | E2 |
| Noor I | Morocco | 2015 | 160 | 1,308,000 |  |  |  | SenerTrough |
| CSNP Urat | China | 2020 | 100 | 1,150,000 | 352 |  | 12 | ET-150 |
| Ilanga I | South Africa | 2018 | 100 | 869,800 | 266 | 1,064 |  | SenerTrough |
| KaXu Solar One | South Africa | 2015 | 100 | 800,000 | 300 | 1,200 | 10 | E2 |
| Shams 1 | United Arab Emirates | 2013 | 100 | 627,840 | 192 | 768 | 12 | Astro (ET-150) |
| CGN Delingha | China | 2018 | 50 | 620,000 | 190 | 760 | 12 | ET-150 |
| Andasol 1 | Spain | 2008 | 50 | 510,120 | 156 | 624 | 12 | SKAL ET-150 |
| SEGS IX | United States | 1990 | 80 | 483,960 |  |  |  | LS-3 |
| Martin | United States | 2010 | 75 | 464,908 | 142 | 1,136 | 6 | LAT 1 |
| Nevada Solar One | United States | 2007 | 72 | 357,200 |  | 760 |  | SGNX-1 |
| ISCC Hassi R'mel | Algeria | 2011 | 20 | 183,860 | 56 | 224 |  | Astro (ET-150) |
| Thai Solar Energy 1 | Thailand | 2012 | 5 | 45,000 | 19 | 86 | 10 | SL 4600 |
| Archimede | Italy | 2010 | 4.7 | 31,860 | 9 | 54 | 8 |  |

A **loop** is a row of collectors in series (four in most plants), a **collector** the part
that one drive turns, a **module** one of its parabolic troughs. A EuroTrough ET-150
collector has 12 modules of 28 mirror panels, for 817.5 m² and an aperture 5.76 m wide
[†](https://www.researchgate.net/publication/282858870_Eurotrough_-_Parabolic_Trough_Collector_Developed_for_Cost_Efficient_Solar_Power_Generation).
Andasol 1, with 624 collectors, would then have 209,664 panels.

**MICROSOL-R** (Odeillo, PROMES-CNRS), a research loop of 150 kW thermal: three modules, 12 m
long and 5.7 m wide, one along north-south and two along east-west
[†](https://www.researchgate.net/publication/328822773_MicroSol-R_Versatile_solar_facility_for_research_and_industry).

## Linear Fresnel plants

| Plant | Country | Year | MW | Mirror area (m²) | Lines | Length of a line (m) |
|---|---|---|---|---|---|---|
| Lanzhou Dacheng Dunhuang 50 | China | 2020 | 50 | 1,270,000 | 80 | 1,100 |
| Puerto Errado 2 | Spain | 2012 | 30 | 302,000 | 28 | 940 |
| Huaqiang TeraSolar | China | 2018 | 15 | 170,000 |  |  |
| [eLLO](#ello), Llo | France | 2019 | 9 | 153,000 | 27 | 340 |
| Partanna | Italy | 2021 | 4.26 | 83,200 | 9 | 800 |
| Dadri | India | 2019 | 14 | 33,000 |  |  |
| Kimberlina | United States | 2008 | 5 | 25,988 | 3 | 385 |
| Liddell | Australia | 2012 | 3 | 18,490 | 4 | 403 |
| Rende | Italy | 2014 | 1 | 9,780 |  |  |
| Dhursar | India | 2014 | 125 |  |  |  |
| Puerto Errado 1 | Spain | 2009 | 1.4 |  | 2 | 806 |
| Augustin Fresnel 1 | France | 2012 | 0.3 | 400 | 1 | 40 |

Kimberlina and Liddell are stopped.

### eLLO

At Llo (France), near Odeillo and Thémis: 9 MW, in service since 2019. The builder counts
**95,200 mirrors** on 23,800 panels, for 153,000 m²
[†](https://www.suncnim.com/en/ello-worlds-first-fresnel-thermodynamic-power-plant-energy-storage-capacity),
so about 1.6 m² per mirror.

Augustin Fresnel 1, a prototype of 250 kW thermal, was tested at Thémis from 2008 to 2019.

## Solar furnaces

| Furnace | Country | Thermal power | Heliostats | Area of each (m²) | Facets on each | Concentrator | Source |
|---|---|---|---|---|---|---|---|
| **Odeillo**, PROMES-CNRS | France | 1 MW | 63 | 45 | 15 × 12 | 1,830 m², 9,500 facets | [1], [2], [3], [15] |
| Parkent | Uzbekistan | 1 MW † | 62 or 63 | | | 1,849 m², 10,700 facets | [4], [5] |
| PSA SF60, Almería | Spain | 60 kW † | 1 | 130 † | 130 † | 100 m² † | [6] |
| Mont-Louis | France | 50 kW | 1 | 141 † | 567 † | 90 to 100 m² †, about 860 facets † | [7], [8], [14] |
| PSA SF40, Almería | Spain | 40 kW † | 1 | 100 † | | 8.5 m in diameter, focal length 4.5 m † | [6], [12] |
| DLR, Cologne | Germany | | 1 | 57 † | | 159 facets † | [9], [13] |
| PSI, Villigen | Switzerland | 40 kW † | 1 | 120 † | | 8.5 m in diameter, focal length 5.13 m † | [10] |
| HFSF, NREL | United States | 10 kW † | 1 | 31.8 † | 20 † | 12.5 m² †, 25 facets † | [11] |

**Odeillo**, in service since 1969, has with Parkent the largest concentrator, 54 m wide and
40 m high. Its heliostats are [7.5 m wide and 6 m high][15]: 15 × 12 flat facets, of 500 mm
when built and 495 mm today (figure of PROMES-CNRS). The plan of the field draws them as
7 m by 6.5 m. They stand on terraces, from 24.5 m above the axis of the concentrator to
10.5 m below it. The [plan of the field][1] gives their places and numbers, and the
[thesis of F. Hénault, annex IV][16] a way to build the concentrator facet by facet:
paraboloid of focal length 18 m, eight tiers of 5 m, facets of 48.5 cm on frames of 49 cm.
The thesis counts about 9,500 facets on the concentrator, PROMES-CNRS about 9,000: both are
approximate.

**Parkent**: sources differ on the number of heliostats. A paper on it also describes
heliostats of 45 m² with 180 facets, which are those of Odeillo, so these figures are left
out until checked.

[1]: https://zenodo.org/records/8005925
[2]: https://fr.wikipedia.org/wiki/Four_solaire_d%27Odeillo
[3]: https://doi.org/10.1063/1.5067052
[4]: https://en.wikipedia.org/wiki/Solar_furnace_of_Uzbekistan
[5]: https://www.intechopen.com/chapters/67336
[6]: https://www.psa.es/es/techrep/2021/Annual_Report_2021.pdf
[7]: https://fr.wikipedia.org/wiki/Four_solaire_de_Mont-Louis
[8]: https://four-solaire.fr/description-de-linstallation/
[9]: https://www.dlr.de/en/ff/research-and-transfer/research-infrastructure/high-flux-solar-furnace-and-solar-simulator
[10]: https://www.psi.ch/industry/DienstleistungenTabelle/ENE-F26-C-10_en1.pdf
[11]: https://www.nlr.gov/csp/facility-hfsf
[12]: https://sfera3.sollab.eu/wp-content/uploads/2020/01/The-Plataforma-Solar-de-Almeria-description.pdf
[13]: https://www.dlr.de/en/latest/news/2015/20150915_german-aerospace-day-at-dlr-solar-energy-and-a-glimpse-into-the-heart-of-power-plant-turbines_15015/
[14]: https://www.mont-louis.net/histoire-du-four-solaire/
[15]: http://francois.henault.free.fr/odeillo/odeillo.htm
[16]: http://francois.henault.free.fr/odeillo/these/annexes.pdf

## Sources

- Towers: the page of each plant by [HelioCon](https://www.heliocon.org/), linked in the
  tables, read in December 2026. More plants, without facets, in appendix A of
  [Dennis 2022](https://www.heliocon.org/resource_download/An_Overview_of_Heliostats_and_Concentrating_Solar_Power_Tower_Plants.pdf).
- Troughs and Fresnel: [CSP.guru, 2023-07-01](https://doi.org/10.5281/zenodo.8191855),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); a selection of plants and
  columns, with shortened names. The authors ask to cite
  [Lilliestam et al. 2021](https://doi.org/10.1080/15567249.2020.1773580).
- Everything else: linked where it is used.

To correct a figure or add an installation, change the table and link the source. Remove
a † once the document itself has been read.
