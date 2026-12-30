# Etterna Dan

https://etternadan.com

Gives you your 4K dan from your osu!mania plays, your Etterna scores, or both together: overall, and for jack, tech, speed and stamina.

Scores are fetched by osu! or EtternaOnline name. Etterna's and osu!stable's own files work too, when the site is built with `VITE_FILES=1`. They are read in the browser, not uploaded, and never go on the leaderboard. A small server keeps the leaderboard and asks osu! for plays.

## How it works

1. **Scores** come from `Save/LocalProfiles/<id>/Etterna.xml`. Failed, unfinished and invalid scores are left out.
   With an EtternaOnline name, the player's best 750 scores overall and best 500 by chordjack are fetched from its public API instead.
2. **Each chart gets a dan** at the rate it was played, from [Mania Tracker's dan calculator](https://github.com/aleju03/mania-tracker/tree/main/algorithms) compiled to WebAssembly. Charts are found by their Etterna chart key in a table that ships with the site (`charts.bin`, 0.7x to 2.0x). Charts that aren't in it are rated on the spot when the visitor opens their Etterna or Songs folder.
3. **Accuracy becomes osu! accuracy** at OD 8. With the `ReplaysV2` folder it is exact. From the judgement counts alone it is an estimate, 0.11 points off (rms) on 4400 of one player's replays.
4. **A play is worth** its chart's dan, a bit more or less by accuracy. 96% is a pass. Each skill is the mean of the 20 best charts filed under it, and the overall dan is the mean of the skills. These rules are Mania Tracker's. So are the ones for rice and LN hybrids, HR, and dan courses passed in osu!, which set a minimum dan.

### Differences from Mania Tracker

- 4K only.
- Etterna doesn't record releases, so LN dans judge the heads only and are rougher.
- osu! plays by name are the top 200. For players on the leaderboard the server also saves new plays every 4 hours, as Mania Tracker does for players it tracks, and they can add older ones from `scores.db`.
- Dan courses count from their own osu! uploads only, not from copies or Etterna versions. Mania Tracker's skillset practice charts are not credited, because its list isn't public.
- Uploads and rate edits of one chart are matched by their columns in order (`print` in `calc/sm-dan`). Copies with notes added or cut off count as another chart.
- Plays with Difficulty Adjust are left out.

## Leaderboard

`board/` is a small Cloudflare Worker with one Durable Object. It gets a name, fetches the scores and country from EtternaOnline, works out the dan with the same code as the page, and keeps the result. The site shows the leaderboard when it is built with `VITE_BOARD` set to the Worker's address.

```sh
cd board && npm install
npx wrangler dev      # try it locally
npx wrangler deploy
npx wrangler secret put ADMIN_KEY   # lets you remove players, see worker.ts
```

The same Worker asks osu!'s API for a player's plays and passes on `.osu` files. That needs an [osu! OAuth application](https://osu.ppy.sh/home/account/edit#oauth): run `board/set-osu-key.sh`, and use `VITE_OSU=1` when building the site.

Quaver works the same way: the Worker gets a player's best 200 plays, downloads the `.qua` files and rates them once for everyone. Quaver's timing windows are osu!'s at OD 7, so its charts are rated at OD 7 with the judgements as they are. The files need a client secret from a [Quaver application](https://quavergame.com/developers/applications): run `board/set-quaver-key.sh`, and use `VITE_QUAVER=1` when building the site.

## Checks

- 320 of 320 chart and rate pairs gave the same dan and skills in wasm as Mania Tracker's native build.
- Chart keys match Etterna's own cache on 532 of 534 sampled charts.
- The real courses land on their level: REFORM Alpha 11.04, Beta 11.97, Gamma 12.85, Delta 13.89, Epsilon 15.26, Zeta 16.13.

## Work on it

```sh
npm install
npm run dev       # http://localhost:5173, and /preview/?state=result for the design on its own
npm test
npm run build     # to dist/
npm run calc      # rebuild the calculator (Rust, wasm32-unknown-unknown)
```

Growing the chart table from an Etterna install:

```sh
node tools/rate-library.ts ~/Games/etterna 12   # hours of CPU for a big library; carries on where it stopped
node tools/pack-table.ts
```

`calc/vendor` is Mania Tracker's Rust code with these changes: MinaCalc is called through the page instead of wasmtime, the rate floor runs without threads, a chart's facts are kept between rates, and wasm uses musl's `pow`.

## Licences

MIT. The calculator is by [aleju03](https://github.com/aleju03/mania-tracker) (MIT), with estimators by [LeoBlack](https://github.com/LeoBlackMT/osumania_map_analyser) (MIT). MinaCalc is from [Etterna](https://github.com/etternagame/etterna). Their licences are in `calc/vendor`.
