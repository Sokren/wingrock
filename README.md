# WingRock

[Français](README.fr.md)

This is an unofficial Star Citizen fan site, not affiliated with the Cloud Imperium group of companies. All content on
this site not authored by its host or users are property of their respective owners. Official Star Citizen site:
[robertsspaceindustries.com](https://robertsspaceindustries.com).

WingRock is a mining companion for Star Citizen. It runs as a plugin of the SC Telemetry Deck app. Enter the mass
and resistance of a scanned rock, and WingRock tells you if you can fracture it alone, with a gadget, or as a group.

> **Note:** WingRock uses a community formula, not an official one. CIG never published the fracture formula. The
> result can be wrong, and the formula can change with game updates.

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

## Requirements

- SC Telemetry Deck 0.4.0 or later (plugin contract 1.16.0).
- Node.js 24 or later.
- Internet access on the first launch, to download the mining data.

## Install

1. Download `WingRock-X.Y.Z.zip` from the GitHub repository's **Releases** page.
1. Unzip it into the `plugins` folder next to the SC Telemetry Deck app: you get `plugins/WingRock`.
1. In the app, go to **⚙ Options → Plugins** and select **Enable…** next to WingRock.
1. Check the rights it asks for: `read.ship` (to follow your ship) and `read.events` (to receive the page's
   commands). WingRock asks for read access only. Tick the trust box, then select **Enable and start**.
1. Open the WingRock page in the 🧩 tab.

The app picks a free port for the page at each launch. If **Check daily** is on in **⚙ Options → Updates**, the app tells
you when a new WingRock version is out: unzip it the same way, then review it in **⚙ Options → Plugins**.

From the source code: copy the `plugin` folder into `plugins` and rename it `WingRock`.

## Use

1. Select **+ Add** to add your ship, or keep **Auto** and board a mining ship in game.
   Use **✎ Rename**, **⧉ Duplicate**, and **🗑 Delete** under the ship name to manage your ships.
1. Choose your laser head, modules, and gadget.
1. Scan a rock in game, then enter its mass and resistance. The game does not send these values to the app.
1. Read the verdict.

To learn how the result is computed, select **About the calculation** at the bottom of the page.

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

Demo data goes to `.demo-data/`, which Git ignores.

## License

The source code is licensed under the [Mozilla Public License 2.0](LICENSE) (MPL 2.0).

**Logo:** © Sokren, all rights reserved. It is not covered by the project's license: you may not reuse it, including
in a fork (use your own icon). This covers `plugin/ui/logo.svg`.
