"""Builds the Workbench guide's images from the screenshots `apps/vscode/e2e/captures.ts` took.

    python3 tools/workbench-captures/build-gifs.py <screenshots-dir> <output-dir>

Copies each screenshot as an optimised PNG and makes three captioned, animated walkthroughs (GIF) from them: slideshows of
the screenshots, a caption on each saying how the feature is reached. They are not screen recordings. Needs Pillow.
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

shots, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
FONT = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 24)

WALKTHROUGHS = {
    'explorer': [
        ('explorer-store-opened', '1. Command Palette: TypeDBLite: Explorer: Open a Store…'),
        ('explorer-log', '2. Ctrl+Enter, or the ▶ Run lens, runs the statement: the Log tab'),
        ('explorer-table', '3. The Table tab: a row for each answer'),
        ('explorer-graph', '4. The Graph tab: an edge only where a row states it'),
        ('explorer-schema-tree', '5. TypeDBLite Schema, in the Explorer sidebar'),
        ('explorer-schema-graph', '6. The graph icon on its title bar draws the schema'),
        ('explorer-transaction', '7. The status bar: click it for Begin, Commit, Rollback'),
    ],
    'notebook': [
        ('notebook-open', '1. Open a *.tql.md file: each typeql block is a cell'),
        ('notebook-run', '2. Run All (or run a cell): the answer is under the cell'),
    ],
    'doc-graph': [
        ('ingest-report', '1. Command Palette: TypeDBLite: Ingest Documentation'),
        ('doc-graph', '2. Command Palette: TypeDBLite: Doc-Graph: Open a Store'),
        ('doc-graph-detail', '3. Click a node: its facets and neighbours'),
    ],
}

# debugger-stepped is the same picture as debugger-stopped: the program is already paused on the match step.
SKIP = {'debugger-stepped'}
for png in sorted(p for p in shots.glob('*.png') if p.stem not in SKIP):
    Image.open(png).convert('RGB').quantize(colors=128, method=Image.Quantize.MEDIANCUT).save(out / png.name, optimize=True)

for name, frames in WALKTHROUGHS.items():
    images = []
    for shot, caption in frames:
        image = Image.open(shots / f'{shot}.png').convert('RGB')
        bar = Image.new('RGB', (image.width, 44), (0, 90, 160))
        ImageDraw.Draw(bar).text((14, 7), caption, font=FONT, fill='white')
        frame = Image.new('RGB', (image.width, image.height + bar.height))
        frame.paste(image, (0, 0))
        frame.paste(bar, (0, image.height))
        width = 960
        images.append(frame.resize((width, round(frame.height * width / frame.width)), Image.LANCZOS).quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE))
    images[0].save(out / f'{name}-walkthrough.gif', save_all=True, append_images=images[1:], duration=2600, loop=0, optimize=True)
    print(f'{name}-walkthrough.gif: {len(images)} frames')
