# Dvorak imagery: what it is for

The viewer can lay infrared satellite images under the wind field, in the gray shades of the
Dvorak technique. **They are a picture to judge by. They are never fitted, and they change no
number.**

## What you see

An infrared image shows how cold the cloud tops are. Colder tops are higher, where
thunderstorms are deeper. Vernon Dvorak's technique reads a storm's strength from the pattern
of these clouds, and analysts use one fixed set of shades for it, so that a step in
temperature is easy to see:

| Shade | Cloud top, °C | Usually |
|---|---|---|
| Warm medium gray | above 9 | Sea, land, or a clear eye |
| Off white | 9 to -30 | Low cloud, or an eye with some cloud in it |
| Dark gray | -30 to -42 | |
| Medium gray | -42 to -54 | |
| Light gray | -54 to -64 | Deep cloud |
| Black | -64 to -70 | Very deep cloud |
| White | -70 to -76 | The ring around the eye of a strong hurricane |
| Cold medium gray, cold dark gray | below -76, below -81 | The coldest tops |

The steps agree within 1 °C with those
[published by the University of Wisconsin](https://tropic.ssec.wisc.edu/misc/other/faq/faq_enhance.html).

## How to use it

Look at the image **before you accept a fit**, and ask:

1. **Is the center where the eye is?** Turn on *Track* and *Infrared*. A warm spot inside cold
   cloud is the eye. If the adjusted center moved toward it, the image supports the fit. If it
   moved away, look at the stations that pulled it.
2. **Is there an eye at all?** A small, clear eye goes with a small radius of maximum winds. No
   eye, or a large ragged one, goes with a larger one. Compare that with the fitted radius.
3. **Is the storm still a hurricane in shape?** Cloud pushed to one side, or a comma, means
   that wind shear or a front is at work. Neither vortex can represent that well, so expect
   larger errors and trust the fit less.
4. **Was a station under deep cloud when it looked doubtful?** A short squall can explain one
   odd reading.

Two things the image does not tell you:

- **Cloud is not wind.** The coldest clouds can be on one side and the strongest wind on the other.
- **The image is a step of about 20 km,** and is seen at an angle. An eye may seem shifted by 10 km or more.

## Example: Dorian, 6 September 2019, 12:00

![Dorian with the infrared image](images/dvorak.png)

The warm spot beside the storm symbol, about -16 °C with colder cloud round it, is what is left of
the eye, near 35.2° N, 75.8° W. The official center is 35.1° N, 75.7° W, and
the fit to buoys, airports and satellite winds puts it at 35.05° N, 75.73° W. All three agree
within one step of the image. The coldest tops, in black, lie west of the center, while the
vortex has its strongest wind to the southeast, where the storm's motion adds to it.

## Why it is not fitted

- **It is an estimate and not a measurement.** The technique gives an intensity number, which a
  table turns into a maximum wind. Against aircraft in the Atlantic from 1997 to 2001, those
  winds were off by [12 knots as a root mean square, and by 14 knots or more in a quarter of cases](https://ams.confex.com/ams/26HURR/webprogram/Paper75193.html).
- **The best track has it already.** For most storms it is
  [the main source of the archived intensity](https://www.nhc.noaa.gov/pdf/06velden.pdf).
  Fitting to it again would count the same evidence twice.
- **It says little about size,** which matters as much for surge.

So Dvorak rows in a fix file (types such as `DVTS`) are left out and listed. Measured winds from
radar, scatterometers and radiometers are used instead.

## Getting the images

`imagery` downloads them for a track, every 3 hours since 1980, from the
[GridSat-B1 archive](https://www.ncei.noaa.gov/products/gridded-geostationary-brightness-temperature).
It is the only command that needs a network:

```
node src/cli/cyclone.ts imagery TRACK --out infrared.json
```

Then give the file to `view` with `--infrared`, or drop it on the page. The slider beside
*Infrared, Dvorak shades* in the list of layers makes the image fainter. It appears when the
clock is within 90 minutes of an image.
