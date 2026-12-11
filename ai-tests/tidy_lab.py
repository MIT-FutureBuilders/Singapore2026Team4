import base64
import hashlib
import io
import json
import time
import urllib.request
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw
import pandas as pd
import streamlit as st

ROOT = Path(__file__).resolve().parent / "lab-results"
ROOT.mkdir(exist_ok=True)
API = "http://127.0.0.1:11434"

PROMPTS = {
    "Objects": "List all visible movable objects. Use short names and estimated counts. Include small objects. Ignore fixed furniture. Do not invent objects.",
    "Storage": "Enumerate every visible shelf level including the top surface. Separately identify reusable storage containers. Describe location, contents and visible free space. Closed containers have unknown capacity. Exclude ordinary product packaging.",
    "Grounding": "Locate each shelf surface and storage container separately. Return a JSON array with label and bbox_2d [xmin,ymin,xmax,ymax]. Use normalized coordinates from 0 to 1000."
}

def call(path, payload=None):
    req = urllib.request.Request(
        API + path,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"}
    )
    return urllib.request.urlopen(req, timeout=180)

def regions(im, mode):
    w, h = im.size
    boxes = {
        "full": (0, 0, w, h),
        "top": (0, 0, w, int(h * .55)),
        "bottom": (0, int(h * .45), w, h)
    }
    keys = {
        "Full": ["full"],
        "Halves": ["top", "bottom"],
        "Compare": ["full", "top", "bottom"]
    }[mode]
    for k in keys:
        yield k, im.crop(boxes[k])

st.set_page_config(
    page_title="Tidy AI Lab",
    layout="wide"
)

st.title("TIDY / AI LAB")
st.caption("Local AI evaluation workspace")

try:
    with call("/api/tags") as r:
        models = [m["name"] for m in json.load(r)["models"]]
    st.success("Ollama connected")
except Exception as e:
    models = []
    st.error(str(e))

with st.sidebar:
    st.header("Experiment settings")
    chosen = st.multiselect(
        "Models", models,
        default=[m for m in models if m == "qwen3-vl:4b-instruct"]
    )
    tasks = st.multiselect(
        "Tasks", list(PROMPTS),
        default=["Storage"]
    )
    mode = st.radio(
        "Regions", ["Full", "Halves", "Compare"]
    )
    maxruns = st.number_input(
        "New tests per run", 1, 20, 1
    )
    limit = st.number_input(
        "Output tokens", 128, 2048, 768, 128
    )
    cooldown = st.number_input(
        "Cooldown seconds", 10, 120, 30
    )
    supervised = st.checkbox(
        "Computer is cool and supervised"
    )

files = st.file_uploader(
    "Upload test photos",
    type=["jpg", "jpeg", "png", "webp"],
    accept_multiple_files=True
)

with st.expander("Edit prompts"):
    prompts = {
        t: st.text_area(t, PROMPTS[t])
        for t in tasks
    }

def run_tests():
    new = 0
    for f in files:
        raw = f.getvalue()
        im = ImageOps.exif_transpose(
            Image.open(io.BytesIO(raw))
        ).convert("RGB")
        im.thumbnail((1920, 1920))

        for region, tile in regions(im, mode):
            buf = io.BytesIO()
            tile.save(buf, format="JPEG", quality=95)
            b = buf.getvalue()

            for model in chosen:
                for task in tasks:
                    options = {
                        "temperature": 0.1,
                        "num_ctx": 8192,
                        "num_predict": int(limit)
                    }

                    meta = {
                        "image": f.name,
                        "model": model,
                        "task": task,
                        "region": region,
                        "prompt": prompts[task],
                        "options": options
                    }

                    key = hashlib.sha256(
                        b + json.dumps(
                            meta, sort_keys=True
                        ).encode()
                    ).hexdigest()

                    path = ROOT / (key + ".json")

                    if path.exists():
                        old = json.loads(path.read_text())
                        if old.get("status") == "complete":
                            st.info("Cached: " + f.name + " / " + task)
                            continue

                    if new >= maxruns:
                        return

                    if new:
                        time.sleep(cooldown)

                    new += 1
                    st.subheader(
                        f"{f.name} | {model} | {task} | {region}"
                    )
                    st.image(tile, width=400)

                    output = ""
                    display = st.empty()
                    start = time.monotonic()
                    final = {}
                    row = dict(meta, status="failed")

                    payload = {
                        "model": model,
                        "messages": [{
                            "role": "user",
                            "content": prompts[task],
                            "images": [
                                base64.b64encode(b).decode()
                            ]
                        }],
                        "stream": True,
                        "keep_alive": 0,
                        "options": options
                    }

                    try:
                        with call("/api/chat", payload) as r:
                            for line in r:
                                data = json.loads(line)

                                if data.get("error"):
                                    raise RuntimeError(data["error"])

                                output += data.get(
                                    "message", {}
                                ).get("content", "")

                                display.code(output or "Generating...")

                                if data.get("done"):
                                    final = data
                                    break

                                if time.monotonic() - start > 180:
                                    raise TimeoutError("Test timed out")

                        row["status"] = (
                            "complete"
                            if final and output.strip()
                            and final.get("done_reason") != "length"
                            else "incomplete"
                        )

                        row["input_tokens"] = final.get("prompt_eval_count")
                        row["output_tokens"] = final.get("eval_count")
                        row["done_reason"] = final.get("done_reason")

                    except Exception as e:
                        row["error"] = str(e)
                        st.error(str(e))

                    finally:
                        row["output"] = output
                        row["seconds"] = round(
                            time.monotonic() - start, 2
                        )
                        tmp = path.with_suffix(".tmp")
                        tmp.write_text(json.dumps(row, indent=2))
                        tmp.replace(path)
                        path.with_suffix(".jpg").write_bytes(b)

                    st.write(row["status"], row["seconds"], "seconds")

                    if row["status"] != "complete":
                        return

if st.button(
    "Run / Resume Tests",
    type="primary",
    disabled=not (
        files and chosen and tasks and supervised
    )
):
    run_tests()
    st.success("Results saved")

st.header("Saved Results")

records = []
for p in sorted(
    ROOT.glob("*.json"),
    key=lambda p: p.stat().st_mtime,
    reverse=True
):
    try:
        records.append((p, json.loads(p.read_text())))
    except Exception:
        pass

if records:
    data = [r for _, r in records]
    df = pd.DataFrame(data)

    st.dataframe(df.drop(
        columns=["output", "prompt", "options"],
        errors="ignore"
    ))

    st.download_button(
        "Export JSON",
        json.dumps(data, indent=2),
        "tidy-results.json"
    )

    st.download_button(
        "Export CSV",
        df.to_csv(index=False),
        "tidy-results.csv"
    )

    for p, r in records:
        with st.expander(
            f"{r['image']} | {r['task']} | {r['region']}"
        ):
            if p.with_suffix(".jpg").exists():
                image = Image.open(p.with_suffix(".jpg"))
                if r["task"] == "Grounding":
                    try:
                        output = r["output"]
                        entries = json.loads(
                            output[output.index("["):output.rindex("]")+1]
                        )
                        draw = ImageDraw.Draw(image)
                        w, h = image.size
                        for entry in entries:
                            box = entry["bbox_2d"]
                            if len(box) == 4 and all(
                                0 <= v <= 1000 for v in box
                            ):
                                x, y, X, Y = box
                                if x < X and y < Y:
                                    draw.rectangle(
                                        (x*w/1000, y*h/1000,
                                         X*w/1000, Y*h/1000),
                                        outline="red", width=4
                                    )
                    except Exception:
                        pass

                st.image(image, width=450)

            st.code(r.get("output", ""))

else:
    st.info("No saved experiments yet.")

st.caption("AI predictions require manual accuracy verification.")
