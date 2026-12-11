import sys
import io
import json
import base64
import urllib.request
from pathlib import Path
from PIL import Image, ImageOps

MODEL = "qwen3-vl:4b-instruct"

PROMPT = (
    "List all visible movable objects in this image. "
    "Look carefully at small and partially visible objects. "
    "Use short object names, one per line. "
    "Describe unfamiliar objects by their appearance. "
    "Ignore furniture. Output in English only. "
    "Do not repeat identical entries. No explanations. "
    "Stop when the list is complete."
)

OPTIONS = {
    "temperature": 0.1,
    "repeat_penalty": 1.25,
    "num_ctx": 8192,
    "num_predict": 512
}

path = Path(sys.argv[1]).expanduser()

if not path.is_file():
    sys.exit(f"Image not found: {path}")

img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
img.thumbnail((1920, 1920))
w, h = img.size

regions = {
    "full": (0, 0, w, h),
    "top": (0, 0, w, int(h*0.55)),
    "bottom": (0, int(h*0.45), w, h),
    "TL": (0, 0, int(w*0.55), int(h*0.55)),
    "TR": (int(w*0.45), 0, w, int(h*0.55)),
    "BL": (0, int(h*0.45), int(w*0.55), h),
    "BR": (int(w*0.45), int(h*0.45), w, h)
}

folder = Path("results") / path.stem
folder.mkdir(parents=True, exist_ok=True)

results = []

def save_results():
    (folder / "report.json").write_text(
        json.dumps(results, indent=2, ensure_ascii=False)
    )

for name, box in regions.items():

    tile = img.crop(box)
    tile.save(folder / f"{name}.jpeg", quality=95)

    buffer = io.BytesIO()
    tile.save(buffer, format="JPEG", quality=95)
    encoded = base64.b64encode(buffer.getvalue()).decode()

    payload = {
        "model": MODEL,
        "messages": [{
            "role": "user",
            "content": PROMPT,
            "images": [encoded]
        }],
        "stream": False,
        "options": OPTIONS,
        "keep_alive": "15m"
    }

    request = urllib.request.Request(
        "http://127.0.0.1:11434/api/chat",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"}
    )

    print(f"\nTesting {name} ...", flush=True)

    try:
        with urllib.request.urlopen(request, timeout=300) as response:
            data = json.load(response)

        result = {
            "region": name,
            "resolution": list(tile.size),
            "output": data["message"]["content"],
            "input_tokens": data.get("prompt_eval_count"),
            "output_tokens": data.get("eval_count"),
            "total_seconds": data.get("total_duration", 0) / 1e9,
            "load_seconds": data.get("load_duration", 0) / 1e9,
            "input_seconds": data.get("prompt_eval_duration", 0) / 1e9,
            "generation_seconds": data.get("eval_duration", 0) / 1e9,
            "done_reason": data.get("done_reason")
        }

        results.append(result)
        save_results()

        print(result["output"])
        print(f"Time: {result['total_seconds']:.2f}s")
        print(f"Input tokens: {result['input_tokens']}")
        print(f"Output tokens: {result['output_tokens']}")

    except Exception as error:
        print(f"FAILED: {error}")
        results.append({"region": name, "error": str(error)})
        save_results()
        break

print(f"\nReport saved to: {folder / 'report.json'}")
