# plug-01 · recorded Ctrl+C and resume

A real terminal session from a fresh public clone of [f4243a7](https://github.com/Manav9547/nightops/commit/f4243a7ec7e1fd3389acf81e25a5cb2dc43d64f1) on Linux with Node 24.24.0, recorded on December 23, 2026. A script typed `npm run plug`, sent Ctrl+C while Inspector was working, then typed the same command again.

- The first process stopped after Sentinel, Detective and Engineer had finished.
- The second process loaded the saved Omega checkpoint, continued at Inspector and ended with `PASS no completed step was repeated`.

[terminal.jsonl](terminal.jsonl) holds every line with its UTC time, including inputs and exit codes, with terminal colour codes removed. The [demo](https://manav9547.github.io/nightops/#demo) shows this session at 2:01, with waits condensed and some lines left out.

This is the controlled booking sample. It restores a known-good file and uses no model account. For process kills during live work, see [night-07](../night-07/). For a kill with a real Tirion proposal, see [unplug-01](../unplug-01/morning.md).
