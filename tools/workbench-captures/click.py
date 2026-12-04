"""click.py <window-id> <x> <y> [right]: one click at (x, y) inside that window, then the pointer goes back where it was.

Needs python-xlib (`pip install python-xlib`, or PYTHONPATH). Used by apps/vscode/e2e/captures.ts for what no command reaches."""
import sys, time
from Xlib import X, display
from Xlib.ext import xtest
d = display.Display()
wid, x, y = int(sys.argv[1], 16), int(sys.argv[2]), int(sys.argv[3])
button = 3 if len(sys.argv) > 4 and sys.argv[4] == 'right' else 1
win = d.create_resource_object('window', wid)
geo = win.translate_coords(d.screen().root, 0, 0)  # the root's origin in the window: negate for the window's in the root
ox, oy = -geo.x, -geo.y
before = d.screen().root.query_pointer()
xtest.fake_input(d, X.MotionNotify, x=ox + x, y=oy + y); d.sync(); time.sleep(0.15)
xtest.fake_input(d, X.ButtonPress, button); d.sync(); time.sleep(0.05)
xtest.fake_input(d, X.ButtonRelease, button); d.sync(); time.sleep(0.2)
xtest.fake_input(d, X.MotionNotify, x=before.root_x, y=before.root_y); d.sync()
