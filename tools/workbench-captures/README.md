# Workbench screenshots

Regenerates the images in `docs/guides/images/workbench/`, which the [Workbench guide](../../docs/guides/workbench.md) shows.

1. **Screenshots.** From `apps/vscode`, with a display (WSLg is one), ImageMagick's `import`, `xwininfo` and `xprop`:

   ```bash
   node esbuild.e2e.mjs
   TYPEQLITE_E2E_SUITE=captures.cjs TYPEQLITE_CAPTURE_DIR=/some/folder \
     TYPEQLITE_CAPTURE_CLICK=../../tools/workbench-captures/click.py node e2e/out/run.cjs
   ```

   This launches the pinned VS Code on a clean workspace (`apps/vscode/e2e/capture-workspace`) with this checkout's extension, drives each
   feature by command, and photographs **only that VS Code window** (found through its process id), never the screen. A scene that cannot
   be reached is reported and skipped. `TYPEQLITE_CAPTURE_CLICK` is optional: the results panel's Table and Graph tabs are inside a webview
   and cannot be reached by a command, so `click.py` (needs `pip install python-xlib`) makes one click on the test window and puts the
   pointer back. Without it those two shots are skipped.
2. **Images.** `python3 tools/workbench-captures/build-gifs.py /some/folder docs/guides/images/workbench` (needs Pillow) writes optimised
   PNGs and three captioned walkthroughs. The walkthroughs are slideshows of the screenshots, not recordings.

When a feature's look or access point changes, run both again and commit the images with the change.
