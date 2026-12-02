"""Load Emuru once (GPU when there is one) and redraw a line in the style of another."""
import time
import torch
from PIL import Image
from huggingface_hub import snapshot_download
from torchvision.transforms import functional as F
from transformers import AutoModel

DEVICE = 'cuda' if torch.cuda.is_available() else 'cpu'


def load():
    t = time.time()
    path = snapshot_download('blowing-up-groundhogs/emuru')
    snapshot_download('blowing-up-groundhogs/emuru_vae')
    model = AutoModel.from_pretrained(path, trust_remote_code=True).eval().to(DEVICE)
    if DEVICE == 'cuda':
        # Half precision on a GPU: half the memory, same letters (8-bit is not: it draws garbage).
        model = model.half()
    print(f'Emuru on {DEVICE}' + (f' ({torch.cuda.get_device_name(0)})' if DEVICE == 'cuda' else '') + f', loaded in {time.time() - t:.0f} s', flush=True)
    return model


def redraw(model, style: Image.Image, style_text: str, text: str) -> Image.Image:
    """`style` is one line of the document, `style_text` what it says; returns `text` drawn like it, 64 px high."""
    style = style.convert('RGB')
    style = style.resize((max(1, style.width * 64 // style.height), 64), Image.BILINEAR)
    x = F.normalize(F.to_tensor(style), [0.5], [0.5]).to(DEVICE)
    if DEVICE == 'cuda':
        x = x.half()
    with torch.no_grad():
        return model.generate(style_text=style_text, gen_text=text, style_img=x, max_new_tokens=8 + 4 * len(text))
