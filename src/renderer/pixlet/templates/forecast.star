load("encoding/json.star", "json")
load("render.star", "render")

def place(child, x, y):
    return render.Padding(pad = (x, y, 0, 0), child = child)

def icon_widgets(rows, palette, left, top):
    children = []
    for y, row in enumerate(rows):
        for x in range(len(row)):
            pixel = row[x]
            if pixel in palette:
                children.append(place(render.Box(width = 1, height = 1, color = palette[pixel]), left + x, top + y))
    return children

def small_text(content, color, x, y):
    return place(render.Text(content = content, font = "tom-thumb", color = color), x, y)

def centered_text(content, color, left, width, y):
    text_width = 4 * len(content) - 1
    for i in range(len(content)):
        if content[i] == "I" or content[i] == "1":
            text_width -= 2
    return small_text(content, color, left + (width - text_width) // 2, y)

def days_widget(days, palette, background):
    children = [background]
    width = 21
    start = (64 - len(days) * width) // 2
    for index, day in enumerate(days):
        left = start + index * width
        if index:
            children.append(place(render.Box(width = 1, height = 28, color = "#293945"), left - 1, 2))
        icons = day["icon"]
        children.extend(icon_widgets(icons, palette, left + 6, 9 + (8 - len(icons)) // 2))
        children.extend([
            centered_text(day["name"], "#F5F4ED", left, width, 2),
            centered_text(day["high"], "#FFD15C", left, width, 19),
            centered_text(day["low"], "#65BFFF", left, width, 25),
        ])
    return render.Stack(children = children)

def main(config):
    data = json.decode(config.get("payload_json") or "{}")
    display = data.get("display") or {}
    palette = display.get("palette") or {}
    icons = display.get("iconFrames") or [[]]
    background = render.Box(width = 64, height = 32, color = "#000")
    overview = [
        background,
        place(render.Text(content = display.get("temp") or "--F", font = "6x13", color = "#F5F4ED"), 26, 0),
        small_text(display.get("summary") or "UNAVAILABLE", "#CBD5DF", 3, 18),
        small_text(display.get("high") or "HI --", "#FFD15C", 3, 25),
        small_text(display.get("low") or "LO --", "#65BFFF", 35, 25),
    ]
    if display.get("badge"):
        overview.append(small_text(display["badge"], "#94A3B8", 26, 12))
    pages = [render.Stack(children = overview + icon_widgets(rows, palette, 3, 1)) for rows in icons]
    frames = [pages[i % len(pages)] for i in range(display.get("currentFrameCount") or len(pages))]
    if display.get("days"):
        days = days_widget(display["days"], palette, background)
        frames.extend([days] * display["forecastFrameCount"])
    return render.Root(delay = display.get("animationDelayMs") or 125, show_full_animation = False, child = render.Animation(children = frames))
