"""Render the cloud map stream to a transparent PNG plus overlay metadata for the card."""
import io

from PIL import Image, ImageDraw

from .protocol.cloud_map import SEGMENT_BREAK, CloudMapState

SCALE = 4
WALL = (70, 78, 84, 255)
PATH = (255, 255, 255, 170)
ROBOT = (38, 132, 255, 255)
ROOM_COLORS = [
    (126, 196, 207), (247, 186, 130), (164, 214, 148), (240, 160, 170),
    (182, 166, 230), (250, 218, 120), (140, 190, 240), (215, 180, 150),
]


def render(state: CloudMapState) -> tuple[bytes, dict] | None:
    """Return PNG bytes and metadata (pixel size, room label points, robot point)."""
    grid = state.grid
    if grid is None:
        return None
    w, h = grid.width, grid.height
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = img.load()
    sums: dict[int, list[int]] = {}
    for row in range(h):
        y = h - 1 - row  # grid rows run bottom-up
        base = row * w
        for col in range(w):
            v = grid.cells[base + col]
            if v == 0:
                continue
            if v == 255:
                px[col, y] = WALL
                continue
            r, g, b = ROOM_COLORS[(v - 1) % len(ROOM_COLORS)]
            px[col, y] = (r, g, b, 235)
            s = sums.setdefault(v, [0, 0, 0])
            s[0] += col
            s[1] += y
            s[2] += 1
    img = img.resize((w * SCALE, h * SCALE), Image.NEAREST)
    draw = ImageDraw.Draw(img)

    def to_px(x: int, y: int) -> tuple[float, float]:
        return ((x - grid.min_x + 0.5) * SCALE, (h - 1 - (y - grid.min_y) + 0.5) * SCALE)

    segment: list[tuple[float, float]] = []
    for x, y, tag in state.points:
        if tag == SEGMENT_BREAK:
            if len(segment) > 1:
                draw.line(segment, fill=PATH, width=2, joint="curve")
            segment = []
            continue
        segment.append(to_px(x, y))
    if len(segment) > 1:
        draw.line(segment, fill=PATH, width=2, joint="curve")

    robot = state.robot
    robot_px = None
    if robot is not None:
        cx, cy = to_px(*robot)
        robot_px = [round(cx / (w * SCALE), 4), round(cy / (h * SCALE), 4)]
        draw.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), fill=(255, 255, 255, 255))
        draw.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=ROBOT)

    out = io.BytesIO()
    img.save(out, format="PNG", optimize=True)
    meta = {
        "width": w * SCALE,
        "height": h * SCALE,
        # Room label anchors and robot position as fractions of the image size.
        "rooms": {
            str(room): [round((s[0] / s[2] + 0.5) / w, 4), round((s[1] / s[2] + 0.5) / h, 4)]
            for room, s in sorted(sums.items())
            if s[2] >= 20
        },
        "robot": robot_px,
        "map_timestamp": state.map_timestamp,
    }
    return out.getvalue(), meta
