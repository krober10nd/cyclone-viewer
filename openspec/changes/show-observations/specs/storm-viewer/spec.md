# Spec Delta

## Purpose

Shows a storm, its observations and the effect of an adjustment on a globe, in one page that works offline in any current browser.

## ADDED Requirements

### Requirement: Wind is drawn by meteorological convention
Wind SHALL be drawn as barbs: the staff points to where the wind comes from, a half barb is 5 knots, a full barb 10 and a pennant 50, on the clockwise side in the northern hemisphere and the other side in the southern. Barbs, shading and wind radii SHALL share one scale of colors, with steps at 20, 34, 50, 64, 83, 96 and 113 knots. Station pressure SHALL be plotted as tens, ones and tenths of a hectopascal.

#### Scenario: Barb of 65 knots
- **WHEN** a wind of 65 knots is drawn
- **THEN** it has one pennant, one full barb and one half barb

#### Scenario: Wind from the east
- **WHEN** a wind from 90 degrees is drawn in the northern hemisphere
- **THEN** the staff points east and the barbs are on its south side
- **AND** in the southern hemisphere they are on its north side

#### Scenario: Pressure at a station
- **WHEN** a station reports 960.7 hPa
- **THEN** it is plotted as 607

### Requirement: The earth is a sphere that turns
The map SHALL be an orthographic view of the earth that the user can turn and zoom, and SHALL open on the Atlantic and the East Pacific. It SHALL work in every basin.

#### Scenario: Place under the pointer
- **WHEN** the earth is dragged from one pixel to another
- **THEN** the place that was under the first is under the second, within 0.5 pixels

#### Scenario: Far side of the earth
- **WHEN** a place is more than 90 degrees from the middle
- **THEN** it is not drawn

### Requirement: One page holds everything
`view` SHALL write one page with the program, the coastline and the files given, and the page SHALL request nothing from a network.

#### Scenario: Page without a network
- **WHEN** a page is written for Dorian
- **THEN** it has no address of another host in a script, style, image or link
- **AND** the program inside it gives the same wind at a place and time as the library

#### Scenario: Files are recognized
- **WHEN** a track, buoys, airport reports, satellite fixes and infrared images are opened in any order
- **THEN** each is recognized by its content

### Requirement: Before and after can be compared
After a fit the viewer SHALL show the wind field of the original track, that of the adjusted track, their difference, and both side by side. It SHALL show whether the check on omitted sources supports the adjustment.

#### Scenario: Fit Dorian in the page
- **WHEN** the page for Dorian opens and has fitted the track
- **THEN** all four views can be chosen, and the page says that the check supports the adjustment

### Requirement: Observations can be inspected and discarded
The viewer SHALL list each source with its judgment, and SHALL discard a source or a reading, or take it back, with one click. A click on a station SHALL show its pressure, wind speed and wind direction over time, observed and as the vortex gives them before and after.

#### Scenario: Click a buoy and discard it
- **WHEN** buoy 41013 is clicked on the map, and then the button that discards it
- **THEN** its time series opens, and it is listed as discarded
- **AND** a second click on the button takes it back

### Requirement: Layers can be folded away
The viewer SHALL have a list of layers on the left whose groups open and close with a click, and which can be hidden as a whole.

#### Scenario: Close a group of layers
- **WHEN** the heading of the observations is clicked, and then the button that hides the list
- **THEN** the group closes, and then the whole list is gone and the map is wider
