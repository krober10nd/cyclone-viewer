# Observations for testing

| File | Content | Source |
|---|---|---|
| `dorian-2019-buoys.csv` | Hourly readings of 5 buoys, 5 September 06:00 to 6 September 21:00, 2019 | National Data Buoy Center, through the [CoastWatch data server](https://coastwatch.pfeg.noaa.gov/erddap/info/cwwcNDBCMet/index.html), dataset `cwwcNDBCMet` |
| `dorian-2019-track.csv` | Best track, 5 September 00:00 to 7 September 00:00, 2019 | National Hurricane Center best track, from the [University Corporation for Atmospheric Research copy](https://hurricanes.ral.ucar.edu/repository/data/bdecks_open/2019/) |

Both were copied by hand on 1 January 2027 from what those servers displayed, because files
could not be downloaded directly. Replace them with direct downloads when possible. The
track has no wind radii, and leaves out the landfall row at 12:30 on 6 September.

- Winds are as measured: 8-minute averages at the sensor, not adjusted to 10 m. The buoy
  center gives about 5 m for 3-metre buoys. The heights of 41037 and 41064, which other
  institutions run, were not found.
- Blank means not given. 41037 has no pressure from 06:08 to 20:08 on 6 September.
- 41037 repeats its wind exactly at 04:08 and 05:08 on 6 September while the pressure
  changes. The second is probably a stuck reading, and the trial leaves it out.
- The data server gives one position for each station, which may not be its position in an
  earlier year.
