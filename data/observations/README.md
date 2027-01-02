# Observations for testing

Copied by hand on 1 January 2027 from what the servers displayed, because files could not be
downloaded directly. Replace them with direct downloads when possible.

| File | Content | Source |
|---|---|---|
| `dorian-2019-buoys.csv` | 5 buoys, hourly, 5 to 6 September 2019 | [1] |
| `ike-2008-buoys.csv` | 3 buoys and an oil platform, hourly, 11 to 13 September 2008 | [1] |
| `helene-2024-buoys.csv` | 2 buoys, hourly, 24 to 27 September 2024 | [1] |
| `dorian-2019-airports.csv` | 3 airports in North Carolina, 43 reports, 5 to 6 September 2019 | [5] |
| `dorian-2019-track.csv` | Best track with wind radii | [2] |
| `ike-2008-track.csv` | Best track with wind radii | [3] |
| `helene-2024-track.dat` | Best track, without the rows between synoptic hours at landfall | [2] |
| `dorian-2019-fixes.dat`, `helene-2024-fixes.dat` | Satellite fixes, first 32 fields | Radar [4], others [2] |
| `dorian-2019-infrared.json` | Cloud top temperature at 12:00 on 6 September 2019, every third point (0.21 degrees), to the nearest kelvin | [6] |

1. National Data Buoy Center, through the [CoastWatch data server](https://coastwatch.pfeg.noaa.gov/erddap/info/cwwcNDBCMet/index.html), dataset `cwwcNDBCMet`
2. [University Corporation for Atmospheric Research](https://hurricanes.ral.ucar.edu/repository/data/), copies of National Hurricane Center files
3. [International Best Track Archive](https://ncics.org/ibtracs/index.php?name=v04r01-2008245N17323), version 4.01
4. [Center for Satellite Applications and Research](https://www.star.nesdis.noaa.gov/socd/mecb/sar/sarwinds_tropical.php), synthetic aperture radar winds
5. [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/request/download.phtml), airport weather reports: Cape Hatteras (HSE), Wilmington (ILM) and Beaufort (MRH)
6. [GridSat-B1](https://www.ncei.noaa.gov/products/gridded-geostationary-brightness-temperature), National Centers for Environmental Information

- Buoy winds are 8-minute averages as measured, not adjusted to 10 m. `wind_averaging_minutes`
  is the National Data Buoy Center's standard for buoys, and blank for the platform.
- **`anemometer_height_m` is assumed for every buoy**: 5 m, and 10 m for 42001. The 122 m of
  the platform 42361 is from the National Hurricane Center's report on Ike.
- 42047 reports every half hour. Only the readings on the hour are here.
- Fix files hold every satellite row with wind radii in the period, used or not. Rows of
  other kinds were left out.
- 41037 repeats its wind at 04:08 and 05:08 on 6 September 2019. It is kept here, and the
  library leaves the second out.
- The data server gives one position for each station, which may not be its position in an
  earlier year.
