# Spec Delta

## Purpose

Reads infrared satellite images and shows them in the gray shades of the Dvorak technique, as a picture of the storm's cloud structure. They are never used in a fit.

## ADDED Requirements

### Requirement: Temperatures are shown in Dvorak shades
The library SHALL give each cloud top temperature the shade of the "BD" enhancement, and the name that analysts use.

#### Scenario: Shades of the Dvorak technique
- **WHEN** temperatures of -35, -50, -60, -67, -73, -78 and -85 degrees Celsius are shaded
- **THEN** they are dark gray, medium gray, light gray, black, white, cold medium gray and cold dark gray

### Requirement: Images are read from one file
The library SHALL read a file with one or more images, each with its time, position and temperatures in kelvins, and SHALL refuse one with temperatures outside 150 to 350 kelvins.

#### Scenario: Hurricane Dorian at Cape Hatteras
- **WHEN** `data/observations/dorian-2019-infrared.json` is read
- **THEN** it has one image of 55 by 55 temperatures at 2019-09-06 12:00, from 205.5 to 298.5 kelvins

#### Scenario: Image with missing rows
- **WHEN** an image has fewer temperatures than its rows and columns
- **THEN** it is refused, and the message gives both numbers

### Requirement: Images can be downloaded
The command `imagery` SHALL download images around the storm from the GridSat-B1 archive, every 3 hours or a multiple of it, and SHALL list the times without an image. No other command SHALL use the network.

#### Scenario: Images of a track
- **WHEN** `imagery` is run on Dorian and the archive answers
- **THEN** the file written holds one image for every 3 hours of the track

#### Scenario: Archive that cannot be reached
- **WHEN** the archive does not answer
- **THEN** the command stops after three attempts, says why, writes nothing and exits with 1
