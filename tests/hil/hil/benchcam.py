"""The bench camera as an instrument: how much blue LED light a region of its frame holds.

The camera is the Microsoft LifeCam HD-3000 aimed at the bench (1280x720). It is driven through its own venv
(~/.venvs/benchcam: opencv-python 4.9, numpy < 2, pyobjc AVFoundation), whose snap.py finds the camera by name: OpenCV
numbers AVFoundation cameras by uniqueID order, which shifts as virtual cameras come and go. Camera access belongs to the
app this runs under (System Settings > Privacy & Security > Camera). Nothing here moves or touches a board.

The measure is a pixel count: within a window of the frame, the pixels whose blue channel is over 200 and over both
others by 40 - the halo of a lit blue LED. A white-saturated LED core does not count (its channels are equal) and a red
or green LED does not either, so the board's red power LED beside W3's status LED adds nothing; an unlit pixel and the
blue PCB in room light stay far below 200.
"""
import json
import os
import subprocess

VENV_PY = os.path.expanduser("~/.venvs/benchcam/bin/python")
SNAP_DIR = os.path.expanduser("~/.venvs/benchcam")
CAMERA = "LifeCam"

# W3's status LED - the ESP32-S3 DevKit's RGB pixel on GPIO48 - in the camera's RAW frame (not the levelled board-map
# photo), measured on 2026-10-12 at about (1030, 408) of 1280x720: a 60-pixel square around it, normalised x0, y0,
# x1, y1. It leaves out the red power LED's own light 28 px to the right, the probe LEDs in the front row and W2. A
# bench.json "camera": {"w3_led": [x0, y0, x1, y1]} overrides it; re-measure after the camera or W3 moves.
W3_LED_WINDOW = (0.781, 0.525, 0.828, 0.608)

_SCRIPT = r"""
import json, sys, time
sys.path.insert(0, sys.argv[1])
import AVFoundation as AV
import cv2
import numpy as np
from snap import camera_index

out, name, frames = sys.argv[2], sys.argv[3], int(sys.argv[4])
x0, y0, x1, y1 = (float(v) for v in sys.argv[5].split(","))
if AV.AVCaptureDevice.authorizationStatusForMediaType_(AV.AVMediaTypeVideo) != 3:
    sys.exit("camera access not allowed (System Settings > Privacy & Security > Camera)")
idx, cam = camera_index(name)
cap = cv2.VideoCapture(idx, cv2.CAP_AVFOUNDATION)
if not cap.isOpened():
    sys.exit(f"could not open {cam} (index {idx})")
cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
for _ in range(25):                     # exposure settles
    cap.read()
    time.sleep(0.04)
res, last, box = [], None, None
for _ in range(frames):
    ok, f = cap.read()
    if ok:
        h, w = f.shape[:2]
        box = (int(x0 * w), int(y0 * h), int(x1 * w), int(y1 * h))
        roi = f[box[1]:box[3], box[0]:box[2]].astype(int)
        b, g, r = roi[..., 0], roi[..., 1], roi[..., 2]
        res.append(int(((b > 200) & (b - np.maximum(r, g) > 40)).sum()))
        last = f
    time.sleep(0.12)
cap.release()
if last is None:
    sys.exit(f"{cam} gave no frame")
cv2.rectangle(last, box[:2], box[2:], (0, 255, 255), 1)
cv2.imwrite(out, last)
print(json.dumps({"camera": cam, "blue": res, "box": box}))
"""


# find_blinking_led: blue-LED masks of BASE_FRAMES frames, then "READY" on stdout; after the parent's "GO" (its trigger
# has run), BLINK_S of frames. A pixel blue in >= 75% of the first and <= 25% of the second turned its blue off.
_FIND_SCRIPT = r"""
import json, sys, time
sys.path.insert(0, sys.argv[1])
import AVFoundation as AV
import cv2
import numpy as np
from snap import camera_index

out, name, base_n, blink_s = sys.argv[2], sys.argv[3], int(sys.argv[4]), float(sys.argv[5])
if AV.AVCaptureDevice.authorizationStatusForMediaType_(AV.AVMediaTypeVideo) != 3:
    sys.exit("camera access not allowed (System Settings > Privacy & Security > Camera)")
idx, cam = camera_index(name)
cap = cv2.VideoCapture(idx, cv2.CAP_AVFOUNDATION)
if not cap.isOpened():
    sys.exit(f"could not open {cam} (index {idx})")
cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
for _ in range(25):                     # exposure settles
    cap.read()
    time.sleep(0.04)

def mask(f):
    f = f.astype(int)
    b, g, r = f[..., 0], f[..., 1], f[..., 2]
    return ((b > 200) & (b - np.maximum(r, g) > 40)).astype(np.float32)

base, n, last = None, 0, None
while n < base_n:
    ok, f = cap.read()
    if ok:
        base = mask(f) if base is None else base + mask(f)
        n += 1
        last = f
    time.sleep(0.1)
print("READY", flush=True)
sys.stdin.readline()
blink, m, t0 = None, 0, time.time()
while time.time() - t0 < blink_s:
    ok, f = cap.read()
    if ok:
        blink = mask(f) if blink is None else blink + mask(f)
        m += 1
cap.release()
if base is None or not m:
    sys.exit(f"{cam} gave no frame")
lost = ((base / n >= 0.75) & (blink / m <= 0.25)).astype(np.float32)
h, w = lost.shape
res = {"camera": cam, "frames": [n, m], "lost_px": int(lost.sum())}
if lost.sum() > 0:
    # The LED is where the most pixels went dark close together. Its blink also recolours the wires around it, so
    # the pixels that turned spread wide (2026-12-24: a box around all of them was 147 px and took in W1's and W2's
    # LEDs); the densest 41 px patch is the LED itself, and the window is the measured one's 60 px square there.
    dens = cv2.blur(lost, (41, 41))
    cy, cx = np.unravel_index(int(np.argmax(dens)), dens.shape)
    half = 30
    box = (max(0, int(cx) - half), max(0, int(cy) - half), min(w, int(cx) + half), min(h, int(cy) + half))
    px = int(lost[box[1]:box[3], box[0]:box[2]].sum())
    still = int((base[box[1]:box[3], box[0]:box[2]] / n >= 0.75).sum() - px)   # blue throughout: not the LED
    res.update(px=px, still_blue=still, center=[int(cx), int(cy)], box=box, size=[w, h])
    cv2.rectangle(last, box[:2], box[2:], (0, 255, 255), 1)
cv2.imwrite(out, last)
print(json.dumps(res), flush=True)
"""

FIND_MIN_PX = 40   # this many pixels losing their blue in the densest patch are the LED, wherever the rest went
# A smaller patch is the LED too when it holds most of what turned: one small LED and little else. The camera farther
# back, or a lit room's exposure shrinking the halo, makes the LED that small (2026-12-31, room lit: 32 px turned and
# ~60 px lit, against 222-861 turned and a 540 px lit reference in the dark room of 2026-12-24); noise never gathers so.
FIND_MIN_DENSE_PX, FIND_DENSE_SHARE = 15, 0.6
# The least idle-blue light a FOUND window may show for led.pin_moves_camera to tell lit from dark (dark reads 0-5).
# A configured window is held to 150: once the camera moves it can sit on another board's blue (2026-12-31: 36 px).
LIT_MIN_PX, LIT_MIN_PX_CONFIGURED = 30, 150


def is_led(info):
    """True when find_blinking_led's figures name an LED: FIND_MIN_PX in the densest patch, or FIND_MIN_DENSE_PX there
    making up FIND_DENSE_SHARE of every pixel that turned."""
    px = info.get("px", 0)
    return px >= FIND_MIN_PX or (px >= FIND_MIN_DENSE_PX and px >= FIND_DENSE_SHARE * info.get("lost_px", 0))


def find_blinking_led(out_jpg, trigger, base_frames=10, blink_s=3.0, timeout=60):
    """Where in the frame a blue LED goes dark while trigger() runs: the camera's blue-LED pixels over `base_frames`
    frames, then trigger() (a command that turns the LED another colour for a few seconds - ?IDENTIFY blinks red/green
    for 5 s and saves nothing), then `blink_s` s of frames. The pixels blue in nearly every frame before and nearly none
    after are that LED, however the camera has moved since a window was measured. -> (window, info): window is a
    normalised (x0, y0, x1, y1), a 60 px square on the densest patch of them, or None when that patch is no LED (is_led; the LED
    is out of frame or hidden); info is the script's figures. The frame before the trigger is saved to `out_jpg` with
    the window drawn. Raises CameraMissing / RuntimeError like blue_light."""
    p = subprocess.Popen([VENV_PY, "-c", _FIND_SCRIPT, SNAP_DIR, out_jpg, CAMERA, str(base_frames), str(blink_s)],
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        ready = p.stdout.readline()
        if ready.strip() != "READY":
            p.wait(timeout=timeout)
            last = (p.stderr.read() or ready).strip().splitlines()[-1:]
            if last and "no camera named like" in last[0]:
                raise CameraMissing(f"bench camera: {last[0]}")
            raise RuntimeError(f"bench camera: {last or p.returncode}")
        trigger()
        p.stdin.write("GO\n")
        p.stdin.flush()
        out, err = p.communicate(timeout=timeout)
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()
    if p.returncode != 0:
        raise RuntimeError(f"bench camera: {(err or out).strip().splitlines()[-1:] or p.returncode}")
    info = json.loads(out.strip().splitlines()[-1])
    if not is_led(info):
        return None, info
    w, h = info["size"]
    x0, y0, x1, y1 = info["box"]
    return (round(x0 / w, 4), round(y0 / h, 4), round(x1 / w, 4), round(y1 / h, 4)), info


def available():
    """True when the camera venv and its snap.py are installed on this host."""
    return os.path.exists(VENV_PY) and os.path.exists(os.path.join(SNAP_DIR, "snap.py"))


def w3_led_window(cfg):
    """W3's LED window: bench.json "camera": {"w3_led": [...]}, else W3_LED_WINDOW."""
    v = ((cfg or {}).get("camera") or {}).get("w3_led")
    return tuple(float(x) for x in v) if isinstance(v, list) and len(v) == 4 else W3_LED_WINDOW


class CameraMissing(RuntimeError):
    """No camera named like CAMERA is connected: the bench's camera is unplugged, or on another computer."""


def blue_light(out_jpg, window, frames=8, timeout=60):
    """Grab `frames` frames about 0.12 s apart and count each one's blue-LED pixels in `window` -> the list of counts.
    The last frame is saved to `out_jpg` with the window drawn on it, the evidence a failure points at. Raises
    CameraMissing when no such camera is connected, RuntimeError when it cannot be used."""
    r = subprocess.run([VENV_PY, "-c", _SCRIPT, SNAP_DIR, out_jpg, CAMERA, str(frames), ",".join(str(v) for v in window)],
                       capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        last = (r.stderr or r.stdout).strip().splitlines()[-1:]
        if last and "no camera named like" in last[0]:
            raise CameraMissing(f"bench camera: {last[0]}")
        raise RuntimeError(f"bench camera: {last or r.returncode}")
    return json.loads(r.stdout.strip().splitlines()[-1])["blue"]
