# Changelog

All notable changes to Queue Helper. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.2.7] - 2026-12-16

### Added

- XP → Per Map lets you pick where XP comes from: Automatic, Simulator, Learned or Manual Input
- XP → Per Map shows a dot before each map's XP per play: violet for simulator values, green for your own plays
- Manual Input lets you type a map's XP per play, used by Scan and Suggest too

### Changed

- Automatic uses the simulator's XP for a map until you've played it 5 times, then your plays of it

## [1.2.6] - 2026-12-16

### Changed

- Suggest works in 11 steps: find maps, coolers and heaters, rank, repeats, drop dead weight, forecast, balance, order and a final forecast. When it can't beat your queue, it goes back for the next best maps
- Suggest simulates far less: each map is simulated a few times per strain zone, and Scan and Suggest share those until a level-up, upgrade or prestige
- Suggest shows which map it's simulating, and how many plays it simulated or reused
- Suggest tries the best maps in place of each of your queue's maps, so it finds better queues than before
- Suggest shows how many simulations failed, when any do
- Suggest with two or more skills gives each one plenty of XP: the skill furthest behind its best comes first, even if a skill you already train a lot gets less. Diminishing returns is now just on or off
- Suggest keeps a map that pays well but tips your strain, by adding a short map that evens it out
- Suggest tries new maps at your slowest and fastest rates too, not only at your current one
- Scan and Suggest learn each skill's XP from your real plays when the simulator is far off, as it is for Consistency and Release
- Suggest can plan your queue as if your strain were Fatigued, Past Peak, Peak or Cold, with Strain: Assume
- Skill icons can be turned off in Settings, leaving a dot in each skill's colour
- Suggest shows XP per hour, minute or second, with the same switch as the XP page

### Fixed

- Suggest with two or more skills could never change your queue
- Suggest could keep or add maps you can't pass, since a failed play cools you down
- Scan and Suggest lost the XP of every simulation they kept, so a second run could show 0 XP for your queue and most maps. Simulations kept that way are run again

## [1.2.5] - 2026-12-03

### Changed

- Scan simulates about half as much, with the same result

### Fixed

- Scan and Suggest could use rates you can no longer play after a Speed prestige; they now keep to the rates the server says you have

## [1.2.4] - 2026-12-02

### Changed

- On 7K the window stays small, with a button for each of your 4K characters to switch to

### Fixed

- The medal and genetics XP multipliers and the strain bar now come from the server, so newer medals and genes count
- Suggest could pick 7K maps you'd played; it now uses 4K maps only, and mindblock counts 4K plays only

## [1.2.3] - 2026-12-02

### Added

- Settings → Debug: an API calls list shows the newest 100 calls the add-on made, to copy into a bug report

### Changed

- Picking another character now switches the game to it, after asking, and scans its own queue (no playlist to pick)

## [1.2.2] - 2026-12-01

### Fixed

- Queue Forecast and Suggest: a map you'd fail added strain and XP; now it adds neither, as in the game

## [1.2.1] - 2026-12-01

### Added

- Suggest: New playlist builds a playlist from scratch for the skills you pick
- Suggest: Balance (diminishing returns) keeps one skill from taking over when two or more are picked; hover it for how it works
- Settings: a hidden Debug section (click the version 5 times) can keep every simulation and export your data to a file

### Changed

- Suggest finds better new maps for every goal, using the XP the official sim and players at your level really got
- Suggest builds playlists the way the official sim does, then drops weak maps and repeats good ones
- Suggest: a playlist that slowly drifts out of your zone says about when it leaves
- Suggest: with two or more skills picked, each one goes up instead of the biggest taking over
- Suggest checks its best few playlists again before showing one, so it picks the real best

### Fixed

- Suggest: Steady playlists could still slowly drift out of your zone
- Suggest: the progress bar could jump backwards during Repeats

## [1.1.0] - 2026-11-30

### Added

- Suggest: pick a Mode for each option (Steady, Steady within 6 h, Max XP)
- Suggest: Deadweight finds the maps in your queue that give the least XP
- Suggest: see what changed in your queue (dropped, swapped, moved, new maps)
- Suggest: Override playlist saves the suggestion over your current playlist
- Suggest: "Current" goal counts only the skills your queue trains now
- Suggest: click the XP numbers to see XP per skill
- Pick which playlist to use when you look at another character
- Move the window by dragging its title bar
- The window starts small and opens up after your first scan

### Changed

- Steady now keeps your strain in the same zone for longer, without dropping your maps
- Suggest shows XP per hour, number of maps and plays for both queues
- Queue Forecast and Levels fit the window without scrolling
- Scrolling moves two maps at a time and never stops halfway through a map
- Opening and closing a map in the list is smoother
- Hovering Strain over time moves smoothly from point to point
- Stop now ends Scan, Suggest and Jam right away
- Queues longer than 3 hours show a message instead of scanning
- Levels times are coloured by size (minutes, hours, days), and very long waits show in months and years

### Fixed

- Typing in number fields (like Look ahead) could select the number again
- The game's cursor showed over the window when it opened
- Snow at Cold swung around instead of falling
- Looking at another character used your own queue
- Map lists jumped sideways when a map closed
- The × sign showed cut in half in game
- The add-on got slower the longer it stayed open
- Switching characters quickly could show the wrong character's playlists

## [1.0.0] - 2026-11-29

### Added

- Levels tab: each skill's progress and time to prestige, with your routes
- Jam tab: Speed Jam and Memory for your next plays, checked against your plays
- Suggest tab: builds a better queue for your goals
- Map breakdown: click a map in Per Map or Queue Forecast
- Stage effects
- Sounds
- Character picker
- Fade padding
- Fun closings
- Number colours

### Changed

- Map backgrounds dimmer, with a matte finish
- Scans keep going when the window closes
- Settings: Effects, Sounds, Animations and Fun folders
- Check against your plays folds
- System cursor over the window

### Fixed

- LN Specialist now counts on LN maps

## [0.1.10] - 2026-11-29

### Added

- Skill icons
- Map backgrounds
- Animations

### Changed

- New skill colours
- New Jam tab icon

## [0.1.09] - 2026-11-14

### Added

- XP page: XP per hour, over the look-ahead and per loop, your medals and genetics, each skill's XP and share, and a check against your recent plays
- XP rates per hour, minute or second
- 7K: the Overview shows your 7K strain now (the game's simulator is 4K only, so there's no 7K forecast yet)

### Changed

- Queue Forecast shows each map's song over its difficulty and its number in the queue, and whole rows only

## [0.1.08] - 2026-11-14

### Changed

- The window hides completely while the game's options or Add-ons page is open

## [0.1.07] - 2026-11-14

### Fixed

- Near either end of the bar, the forecast time sits beside its needle instead of running off the edge

## [0.1.06] - 2026-11-14

### Changed

- The bar sits in the middle of its card, with the forecast needle's time right under the needle

### Fixed

- The window didn't fade at all; it fades again when the mouse leaves, and only holds off after a page change until the mouse has been back in

## [0.1.05] - 2026-11-14

### Changed

- The bar's forecast needle is a faint solid line, with its time under it

### Fixed

- The window faded right after changing page, when it shrank away from the mouse
- Hovering Strain over time resized the gauge and bar cards

## [0.1.04] - 2026-11-14

### Added

- Strain display: a bar instead of the gauge, with the stage over its section
- Proportions: Even, Balanced or To scale, so Peak can grow with your Stamina upgrades
- osu! pink as an accent colour

### Changed

- The selected option in settings shows the accent colour
- The window only starts fading once your mouse has been in it and left, not right after opening it or changing page
- A slightly smaller stage name, so it fits inside the gauge

## [0.1.03] - 2026-11-14

### Added

- Settings: forecast, appearance and window options, saved as you change them, with Reset and Undo
- What's new, with a dot on its icon until you've seen the latest version
- Accent colour: any stage colour (Peak by default), your current stage, or your own
- The window fades while the mouse is away, lets clicks through over game menus, and shows the chat through it
- Rescans by itself when you edit the queue

### Changed

- The gauge shows your stage first, with the % under it; staying in Peak reads "Stable for 6 hours"
- Stage colours match the game's bar: Fatigued and the XP Penalty are purple
- "Past Peak" is now "Pushing", as in the game
- The scan's progress bar fills through the strain colours

## [0.1.02] - 2026-11-14

### Changed

- The gauge has the planned size, and its ghost needle is dashed again
- Taller Peak and XP Penalty bands on the graph
- The strain line is smoothed (averaged over a few minutes) instead of zig-zagging with every play

## [0.1.01] - 2026-11-14

### Changed

- Matches the planned design: map names show the title only (the full name is in the tooltip), XP always shows one decimal (6.0K), the side menu runs the full height, and the planned icons

### Fixed

- The ghost needle's time was cut off at the top of the gauge

## [0.1.0] - 2026-11-14

### Added

- Overview: a warm-up gauge with your stage, where you'll be at the end of the look-ahead, and when you reach Peak or the XP Penalty
- Strain over time graph with the Peak and XP Penalty bands; hover it to move the gauge's ghost needle, in 10-minute steps
- Queue Forecast: every play ahead with its XP, strain, length and the bar after it, with the game's arrows
- Scan with a look-ahead of 1 to 24 hours, progress and Stop
- Game modes: 4K forecasts; 7K is recognised and says forecasts aren't available yet
