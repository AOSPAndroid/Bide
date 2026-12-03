"""Load Emuru once (GPU when there is one) and redraw a line in the style of another."""
import contextlib
import os
import time
import torch
from PIL import Image
from huggingface_hub import snapshot_download
from torchvision.transforms import functional as F
from transformers import AutoModel

DEVICE = 'cuda' if torch.cuda.is_available() else 'cpu'
# Full precision by default. Measured on an RTX A1000: fp16 (autocast) turns Georgia
# and Verdana into garbage after a few letters; full precision does not. bf16 keeps
# fp32's range and may hold up: try EMURU_PRECISION=bf16 and compare emuru-check.png.
PRECISION = os.environ.get('EMURU_PRECISION', 'fp32') if DEVICE == 'cuda' else 'fp32'


def load():
    t = time.time()
    path = snapshot_download('blowing-up-groundhogs/emuru')
    snapshot_download('blowing-up-groundhogs/emuru_vae')
    # The weights stay fp32: Emuru converts the style image to fp32 itself, so a
    # model.half() fails on the first line. Lower precision is autocast only.
    model = AutoModel.from_pretrained(path, trust_remote_code=True).eval().to(DEVICE)
    print(f'Emuru on {DEVICE}' + (f' ({torch.cuda.get_device_name(0)}, {PRECISION})' if DEVICE == 'cuda' else '') + f', loaded in {time.time() - t:.0f} s', flush=True)
    return model


def precision():
    if PRECISION in ('fp16', 'bf16'):
        return torch.autocast('cuda', dtype=torch.float16 if PRECISION == 'fp16' else torch.bfloat16)
    return contextlib.nullcontext()


def redraw(model, style: Image.Image, style_text: str, text: str) -> Image.Image:
    """`style` is one line of the document, `style_text` what it says; returns `text` drawn like it, 64 px high."""
    style = style.convert('RGB')
    style = style.resize((max(1, style.width * 64 // style.height), 64), Image.BILINEAR)
    x = F.normalize(F.to_tensor(style), [0.5], [0.5]).to(DEVICE)
    with torch.no_grad(), precision():
        return model.generate(style_text=style_text, gen_text=text, style_img=x, max_new_tokens=8 + 4 * len(text))
