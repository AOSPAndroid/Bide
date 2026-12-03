# Emuru server (optional "AI letters")

Redraws a line of a document in that line's own lettering with
[Emuru](https://huggingface.co/blowing-up-groundhogs/emuru) (MIT, CVPR 2025).
It is used only for edits Bide cannot make from the page itself, and only after
the user agrees that the line is uploaded. Everything else in Bide stays in the
browser.

## Setup (Windows, PowerShell; Linux/macOS are the same with `source .venv/bin/activate`)

```
cd tools\emuru-server
py -3 -m venv .venv            # Python 3.10-3.13
.venv\Scripts\activate
# NVIDIA graphics card (check with: nvidia-smi):
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
# no NVIDIA card:
#   pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
```

The first run downloads the model (2.8 GB) to the Hugging Face cache.

## 1. Check quality and speed

```
python try_emuru.py
```

It prints the time per line and writes `emuru-check.png`. Each group of three
rows shows an invented style line, Emuru's redraw of new text, and the real font.
On a 4-core CPU a whole line takes 25-55 s. On an RTX A1000 a word or amount
takes about 1 s in bf16 (the GPU default; EMURU_PRECISION=fp32 is twice as slow
with the same letters, fp16 garbles some fonts).
`python try_emuru.py --short` redraws only words and amounts, as Bide would.

## 2. Run the service

```
python server.py                       # this machine only, port 8790 (8765 is Bide's own PDF engine)
```

To let other machines reach it, set a token first:

```
$env:BIDE_AI_TOKEN = "<long random value>"
python server.py --host 0.0.0.0 --origin https://<bide's address>
```

`GET /` answers `{"ok": true}`. `POST /redraw` takes
`{"style": "<PNG base64>", "style_text": "...", "text": "..."}` and returns a
PNG 64 px high. Nothing is logged or written to disk.

Known limits: the € sign is not drawn (it is outside the model's training
characters), and on some fonts it slides into italic halfway through a line.
Bide will read each result back and drop lines that do not say the requested text.

## In Bide

OCR settings → **AI letters server**: the address (e.g. `http://127.0.0.1:8790`
when Bide runs on this machine) and the token, if one is set. When a scanned
line lacks a letter that no line of the page can lend, the refusal then offers
**Redraw with AI**, naming the server. Only after that click is the line's
image and its text sent, with the word that holds the missing letters. Bide
reads the drawing again, and uses its letters only if it reads as asked.
