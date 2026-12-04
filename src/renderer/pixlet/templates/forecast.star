load("encoding/json.star", "json")
load("render.star", "render")

def place(child, x, y):
    return render.Padding(pad = (x, y, 0, 0), child = child)

def icon_widgets(rows, palette, left, top):
    children = []
    for y, row in enumerate(rows):
        start = 0
        previous = "."
        for x in range(len(row) + 1):
            pixel = row[x] if x < len(row) else "."
            if pixel != previous:
                if previous in palette:
                    children.append(place(render.Box(width = x - start, height = 1, color = palette[previous]), left + start, top + y))
                start = x
                previous = pixel
    return children

def small_text(content, color, x, y):
    return place(render.Text(content = content, font = "tom-thumb", color = color), x, y)

def divider():
    return place(render.Box(width = 61, height = 1, color = "#293945"), 2, 5)

def featured_text(display, background, dim = None):
    temperature = display["featured"]
    return [
        background,
        divider(),
        small_text(display["badge"], dim or "#94A3B8", 2, 0),
        small_text(display["summary"], dim or "#CBD5DF", 2, 26),
    ] + icon_widgets(temperature["rows"], {"t": dim or display["palette"]["t"]}, temperature["x"], temperature["y"])

def days_labels(days, palette, background):
    labels = [background]
    for day in days:
        if day["dividerX"] != None:
            labels.append(place(render.Box(width = 1, height = 28, color = "#293945"), day["dividerX"], 2))
        for label in day["labels"]:
            labels.extend(icon_widgets(label["rows"], palette, label["x"], label["y"]))
    return labels

def day_icons(days, palette, phase):
    icons = []
    for day in days:
        sprites = day["iconFrames"]
        icons.extend(icon_widgets(sprites[phase % len(sprites)], palette, day["iconX"], 9))
    return icons

def main(config):
    data = json.decode(config.get("payload_json") or "{}")
    display = data.get("display") or {}
    palette = display.get("palette") or {}
    icons = display.get("iconFrames") or [[]]
    background = render.Box(width = 64, height = 32, color = "#000")
    overview = featured_text(display, background) if display.get("featured") else [
        background,
        place(render.Text(content = display.get("temp") or "--F", font = "6x13", color = "#F5F4ED"), 26, 0),
        small_text(display.get("summary") or "UNAVAILABLE", "#CBD5DF", 3, 18),
        small_text(display.get("high") or "HI --", "#FFD15C", 3, 25),
        small_text(display.get("low") or "LO --", "#65BFFF", 35, 25),
    ]
    if display.get("featured"):
        pages = [render.Stack(children = overview + icon_widgets(rows, palette, 4, 7)) for rows in icons]
    else:
        if display.get("badge"):
            overview.append(small_text(display["badge"], "#94A3B8", 26, 12))
        pages = [render.Stack(children = overview + icon_widgets(rows, palette, 3, 1)) for rows in icons]
    frames = [pages[i % len(pages)] for i in range(display.get("currentFrameCount") or len(pages))]
    if display.get("days"):
        days = display["days"]
        for frame in display["transition"]:
            if frame["kind"] == "outgoing":
                children = featured_text(display, background, frame["text"]) + icon_widgets(frame["icon"], palette, frame["x"], frame["y"])
            elif frame["kind"] == "handoff":
                children = [background] + icon_widgets(frame["icon"], palette, frame["x"], frame["y"])
            else:
                visible = days[:frame["columns"]]
                children = days_labels(visible, palette, background) + day_icons(visible, palette, frame["phase"])
            frames.append(render.Stack(children = children))

        labels = days_labels(days, palette, background)
        day_pages = [render.Stack(children = labels + day_icons(days, palette, phase)) for phase in range(max([len(day["iconFrames"]) for day in days]))]
        remaining = display["forecastFrameCount"] - len(display["transition"])
        frames.extend([day_pages[(i + 2) % len(day_pages)] for i in range(remaining)])
    return render.Root(delay = display.get("animationDelayMs") or 125, show_full_animation = False, child = render.Animation(children = frames))
