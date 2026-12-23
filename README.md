# WingRock

[Français](README.fr.md)

This is an unofficial Star Citizen fan site, not affiliated with the Cloud Imperium group of companies. All content on
this site not authored by its host or users are property of their respective owners. Official Star Citizen site:
[robertsspaceindustries.com](https://robertsspaceindustries.com).

WingRock is a mining companion for Star Citizen. It runs as a plugin of the SC Telemetry Deck app. Enter the mass
and resistance of a scanned rock, and WingRock tells you if you can fracture it alone, with a gadget, or as a group.

> **Note:** WingRock uses a community formula, not an official one. CIG never published the fracture formula. The
> result can be wrong, and the formula can change with game updates.

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Install](#install)
- [Use](#use)
- [Mining buttons](#mining-buttons)
- [How the calculation works](#how-the-calculation-works)
- [Data source](#data-source)
- [Report a problem](#report-a-problem)
- [Development](#development)
- [License](#license)

## Features

- Verdict for one rock: alone, with a gadget, or as a group, with a gauge and the power ratio.
- Your gear: ship, laser head, modules, gadget, and number of lasers on the rock.
- **My ships**: each ship keeps its own gear, with an optional name. You can own several ships of the same model.
  The page reopens on the last ship used.
- **All heads** card, always first: try any S1 or S2 head without picking a ship.
- **Auto** ship: WingRock picks the last ship used of the model you board in game. Switch to **Manual** to pick one
  yourself.
- Page in English and French, with light and dark themes. It also works on a tablet or phone through the app.
- Works offline after the first launch, with the last downloaded data.
- Optional **mining buttons**: modules 1 to 3, permanent module, and fracture ⇄ extraction, on one line under
  **My ships**. Off by default: turn them on in **⚙ Options** on the page (see [Mining buttons](#mining-buttons)).

## Requirements

- SC Telemetry Deck 0.5.0 or later (plugin contract 1.20.0). WingRock 0.2.1 still works with the app 0.4.0.
- Node.js 24 or later, only with `sc-telemetry-web.exe`. The portable version of the app already includes it.
- Internet access on the first launch, to download the mining data.

## Install

1. Download `WingRock-X.Y.Z.zip` from the [Releases](https://github.com/Sokren/wingrock/releases) page.
1. Unzip it into the `plugins` folder next to the SC Telemetry Deck app: you get `plugins/WingRock`.
1. In the app, go to **⚙ Options → Connections → Plugins** and select **Enable…** next to WingRock.
1. Check the rights it asks for:
   - `read.ship`, to follow your ship;
   - `read.events`, to receive the page's commands and your answer to a rights request;
   - **Mining (modules, laser type)**, only for the optional mining buttons. Untick it if you do not want them:
     WingRock then only reads.

   WingRock asks for the **Pilot** level only as the ceiling of that mining right: it never sends any other action.
   Tick the trust box, then select **Enable and start**.
1. Open the WingRock page in the 🧩 tab.

The app picks a free port for the page at each launch. If **Check daily** is on in
**⚙ Options → System → Updates**, the app tells you when a new WingRock version is out: unzip it the same way, then
review it in **⚙ Options → Connections → Plugins**.

From the source code: copy the `plugin` folder into `plugins` and rename it `WingRock`.

## Use

1. Select **+ Add** to add your ship, or keep **Auto** and board a mining ship in game.
   Use **✎ Rename**, **⧉ Duplicate**, and **🗑 Delete** under the ship name to manage your ships.
1. Choose your laser head, modules, and gadget.
1. Scan a rock in game, then enter its mass and resistance. The game does not send these values to the app.
1. Read the verdict.

To learn how the result is computed, select **About the calculation** at the bottom of the page.

## Mining buttons

The mining buttons send the game actions of the app's **Mining** group, like a keyboard key:

- **Module 1**, **Module 2**, **Module 3**: use the active modules. A module that the head does not have is greyed out.
- **Permanent**: the permanent module.
- **Fracture ⇄ Extraction**: switches the laser mode. The game does not say which mode is on, so the button shows no
  state.

To turn them on:

1. On the WingRock page, select **⚙ Options**, then turn on **Mining buttons**.
1. If the right is not granted yet, WingRock asks for it. Accept it on the PC, in
   **⚙ Options → Connections → Plugins**, under **Needs your attention**.
1. The **Mining** bar shows under **My ships**.

If you refuse, WingRock can ask again after 30 minutes: turn the option off and on. WingRock never sends the
volatile cargo jettison: it stays in the app's Mining view.

## How the calculation works

WingRock compares the laser power you send to the rock threshold:

```text
Rock threshold = mass ÷ (5 × (1 − R'))
R'             = rock resistance × (1 + head modifier) × (1 + each module) × (1 + gadget)
Power sent     = head max power × (1 + each module's bonus) × number of lasers
Ratio          = power sent ÷ rock threshold
```

- Ratio of 115 % or more: alone.
- Ratio from 70 % to 114 %: with a gadget.
- Ratio under 70 %: group.

These bands are a convention, not a game rule. See [the formula used](docs/formule.md) (in French).

## Data source

WingRock downloads the laser heads, modules, gadgets, and ships from
[api.star-citizen.wiki](https://api.star-citizen.wiki). The data comes from the game files.

- WingRock downloads the data at launch and keeps a local copy in the plugin's data folder.
- The repository and the plugin do not include a copy of the data.
- The wiki terms forbid commercial use. Wiki text is under CC BY-NC-SA 4.0.

## Report a problem

Open an issue if the result does not match the game, or if you know a better formula. Include:

- your gear (ship, head, modules, gadget, number of lasers);
- the rock mass and resistance;
- what happened in game.

## Development

Install the development tools (TypeScript only, the plugin has no runtime dependency):

```bash
npm install
```

Run the tests and the type check:

```bash
npm test
npm run typecheck
```

Run the page without the app, with real wiki data:

```bash
npm run demo
```

Then open `http://127.0.0.1:8811`. Other modes:

- `npm run demo:offline`: uses only the local copy of the data.
- `npm run demo:mole`: acts as if you sat in an ARGO MOLE.
- `node plugin/src/main.ts --demo --mining=refuse`: the simulated player refuses the mining right (granted after
  2.5 s by default). Actions are only written to the console.

Demo data goes to `.demo-data/`, which Git ignores.

**README rule:** both README files, English and French, always have a table of contents. At each release, read them again
in full and compare every part with the code and the release notes, not only the new features.

## License

The source code is licensed under the [Mozilla Public License 2.0](LICENSE) (MPL 2.0).

**Logo:** © Sokren, all rights reserved. It is not covered by the project's license: you may not reuse it, including
in a fork (use your own icon). This covers `plugin/ui/logo.svg`.
