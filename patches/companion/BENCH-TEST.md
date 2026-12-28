# Bench test: Loader core list (gamepc session brief, Dec 22 2026)

Jack approved the plan "Retrocade cores in the Papilio Loader" and said "Start the bench test" (Dec 22). Work on gamepc in C:\development (repos already cloned there or clone fresh). Nothing in Papilio-Labs/papilio-loader gets merged to main: merging deploys papilioworks.com/cores, which is Jack's call after this test.

## 1. FPGA-Companion (Papilio-Retrocade/FPGA-Companion)
- **Update Dec 22 02:45 UTC:** the 1 MB upload fix is already on Companion main as 1f17469 (pushed and tested with a 4 MB SNES ROM by a separate gamepc session). Don't apply it again; the 0001 patch was removed from this folder.
- On current main (1f17469 or later), `git am patches/companion/0002-core-info-rom-dir-rom-exists.patch`. It was regenerated on top of 1f17469 and applies cleanly there. It adds: status page line `PAPILIO_CORE id=0x.. name=".." version=".."`, PAPILIO_FEATURES `core-info rom-dir rom-exists`, `POST /rom-load?dir=<core>` saving into /roms/<core>/, and `GET /rom-exists?dir=&name=` answering "yes <bytes>" or 404 "no". Only syntax-checked against stub headers in the cloud; build with ESP-IDF (idf.py, esp32s3).
- Push to Companion main once the board checks pass (Jack approved no-PR merges); if a check fails, push it to feature/core-info instead. Don't tag or release without asking Jack.
- Uploads run at about 23 KB/s, so a 4 MB file takes about 3 minutes: give curl a long timeout (for example `-m 600`). The Loader's own upload timeouts already allow for this.

## 2. Loader (Papilio-Labs/papilio-loader, branch feature/cores-mcp; contains all four branches)
- `npm ci && npm test` (expect 128 flasher-core + 54 desktop tests passing).
- `GITHUB_TOKEN=<token> node scripts/fetch-cores.mjs --list`: each core should show exactly one bitstream. For any core marked unavailable, fix its `assetPattern`/`tagPattern` in packages/flasher-core/src/data/cores.json, or note that the core needs a `-retrocade` release (SNES snescore and NES nestang had no -retrocade tag on Dec 22).

## 3. On the board (WiFi, SD card in)
With the desktop app's MCP tools (`get_running_core`, `install_core`, `load_game` with allow_core_switch=true) or the cores page served locally (`npm run build --workspace=apps/web`, run fetch-cores.mjs without --list, `npm run serve --workspace=apps/web`, open /cores/):
1. Status page shows the right PAPILIO_CORE for the running core.
2. For each core (C64, Amiga, Atari ST, Mac Plus, Apple IIe, TRS-80, 2600, SNES, NES): switch to it from another core, then load one game; check it lands in /roms/<core>/ and starts. Use Jack's own game/BIOS files only; never commit or record commercial ROMs.
3. A >1 MB SNES ROM uploads and boots.
4. TRS-80 with no /roms/trs80/level2.rom: load stops with the BIOS message, nothing uploaded.
5. A C64 disk still auto-runs; an Atari 2600 ROM still loads.
6. Time one core switch (bootloader, write, back to Companion) and note it.

## Report back
What passed, what failed (with WiFi log lines), core switch time, Companion release tag, any cores.json changes pushed to feature/cores-mcp.
