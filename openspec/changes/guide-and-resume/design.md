# Design

## Averaging period

Harper, Kepert and Ginger (2010, World Meteorological Organization, TD 1555) separate two things that are often mixed up. Averages over 2, 8 or 10 minutes at a fixed time all estimate the same mean wind, and shorter ones only scatter more. The highest such average within a longer period lies above the mean, by a factor that they give. So the 8-minute average of a buoy and the 2-minute average of a land station are not scaled, and a highest 1-minute wind within 10 minutes is divided by 1.05 at sea.

The track's maximum wind is a highest 1-minute average. ADCIRC turns it into a 10-minute mean with its own factor, 0.8928, and the same factor is used here, so that what is fitted is what ADCIRC will do. It is lower than the guidance's factor at sea of 1/1.05. That difference is ADCIRC's and is not corrected here, but the fit absorbs part of it.

## Height

The logarithmic law with a roughness of 1 mm, as before. At 5 m the factor is 1.08. Roughness in strong wind is larger, up to about 3 mm, which would make it 1.09. That is small beside the error of 10 percent that is assumed for a wind.

## Fitting to pressure or to wind

Both, one or the other. The unused quantity is still compared. Results for the three storms in the repository, for the symmetric vortex, as errors at sources left out of the fit:

| Storm | Track as it was | Both | Pressure only | Pressure only, maximum wind kept | Wind only |
|---|---|---|---|---|---|
| Dorian 2019 | 5.3 hPa, 14.0 kt | 2.4, 11.6 | 2.4, **10.6** | 3.2, **14.5** | **3.7**, 12.6 |
| Ike 2008 | 5.6 hPa, 15.4 kt | 4.3, 10.0 | 5.5, **12.7** | 5.3, **16.4** | **5.5**, 12.6 |
| Helene 2024 | 8.5 hPa, 10.3 kt | 8.4, 9.7 | 7.9, **10.7** | 7.9, **10.4** | **8.5**, 10.7 |

Bold numbers are independent: the fit never saw that quantity. Wind from pressure was better than the track's wind in two storms and not in the third. Keeping the track's maximum wind while fitting pressure was worse in all three. Three storms settle nothing, so both stays the usual choice and the others can be chosen.

With wind alone, central pressure is held. In this vortex it has little effect on wind, so wind cannot determine it, and it would drift.

## Meaningful change

Each fitted value has an uncertainty. New observations matter if a value moves by more than that uncertainty had been. This is a low bar on purpose: the cost of a false alarm is one more run.

Fits are compared only if the vortex and the choice of quantities are the same. Otherwise a change would say nothing about the observations.

## Projects

One JSON file with the text of every opened file, so that it can be opened on another computer. A fit is kept as its edits and its results, and the track is made again from its file. A mesh above 40 MB is left out, and the user is told. The browser also keeps the last project, without the mesh if that does not fit in its few megabytes.

## Hindcast

Fixes after the current time are dropped when a track is opened. `check` and `convert` do not drop them, because those commands are about files and not about storms. Forecasts are a later change, `browse-forecasts`.

## Demonstration

It uses the same page and the same functions as real work, with files that are in every page, about 110 kB. The user's own storm is put away first and comes back at the end.
