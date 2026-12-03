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
# bf16 by default on a GPU. Measured on an RTX A1000 on 30 short redraws: bf16
# gave the same letters as fp32 at half the time (1.1 s against 2.3 s); fp16 turned
# Georgia and Verdana into garbage. EMURU_PRECISION=fp32 (or fp16) overrides.
PRECISION = os.environ.get('EMURU_PRECISION', 'bf16') if DEVICE == 'cuda' else 'fp32'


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


def redraw(model, style: Image.Image, style_text: str, text: str):
    """`style` is one line of the document, `style_text` what it says; returns `text` drawn like it, 64 px high (None: nothing drawn)."""
    style = inked_part(style.convert('RGB'))
    style = style.resize((max(1, style.width * 64 // style.height), 64), Image.BILINEAR)
    x = F.normalize(F.to_tensor(style), [0.5], [0.5]).to(DEVICE)[None]
    # Emuru's own generate() makes the picture through numpy, which has no bf16:
    # the same steps here, back in fp32 before the conversion.
    with torch.no_grad(), precision():
        imgs, ends = generate(model, style_text + ' ' + text, x, 8 + 4 * len(text))
    out = ((imgs.float() + 1) / 2)[0, ..., x.size(-1):ends].clamp(0, 1).cpu()
    if out.size(-1) < 2:
        return None  # the model stopped before drawing anything
    return trim(F.to_pil_image(out))


def generate(model, text, x, max_new):
    """Emuru's generation loop (its _generate), with the text encoded once and the
    decoder's earlier steps cached: the same latents (within 1e-5) 6-7x faster on a
    CPU. The style line is encoded by its latent mean, not a random sample, so a
    word is drawn the same way every time. Returns the image and where it ends."""
    ids = model.tokenizer([text], return_tensors='pt').input_ids.to(DEVICE)
    enc = model.T5.encoder(input_ids=ids)
    style = model.query_rearrange(model.vae.encode(x.float()).latent_dist.mean)
    sos, pad = model.sos.weight[None], model.padding_token[None]
    out = model.T5(encoder_outputs=enc, decoder_inputs_embeds=torch.cat([sos, model.vae_to_t5(style)], 1), use_cache=True)
    canvas = torch.cat([style, model.t5_to_vae(out.logits[:, -1:]).to(style.dtype)], 1)
    stop = -1
    for _ in range(max_new - 1):
        stop = stops_at(model, canvas, pad)
        if stop >= 0:
            break
        out = model.T5(encoder_outputs=enc, decoder_inputs_embeds=model.vae_to_t5(canvas[:, -1:]), past_key_values=out.past_key_values, use_cache=True)
        canvas = torch.cat([canvas, model.t5_to_vae(out.logits[:, -1:]).to(style.dtype)], 1)
    imgs = torch.clamp(model.vae.decode(model.z_rearrange(canvas)).sample, -1, 1)
    return imgs, (stop * 8 if stop >= 0 else imgs.size(-1))


def stops_at(model, canvas, pad, after=10, patience=1):
    """Where the drawing ends: the first window of `after` latents all but `patience` of
    them padding (cosine similarity to the padding token over its threshold), else -1."""
    sim = torch.nn.functional.cosine_similarity(canvas.float(), pad.float(), dim=-1)[0]
    w = min(after, sim.numel())
    hits = ((sim > model.padding_token_threshold).unfold(0, w, 1).int().sum(1) > w - patience).nonzero()
    return int(hits[0]) if hits.numel() else -1


def inked_part(im: Image.Image) -> Image.Image:
    """The style line without the blank paper on its left and right (a quarter of its
    height kept as margin): after a long blank stretch the model takes the line as
    finished and draws nothing."""
    g = im.convert('L')
    w, h = g.size
    px = g.load()
    cols = [x for x in range(w) if min(px[x, y] for y in range(h)) < 160]
    if not cols:
        return im
    m = h // 4
    return im.crop((max(0, cols[0] - m), 0, min(w, cols[-1] + 1 + m), h))


def trim(im: Image.Image) -> Image.Image:
    """Drop a pale mark the model leaves after the word: a separate blob, more than
    a letter's width after the last letter, at a third of the letters' darkness or
    less (the marks seen are about a tenth; a real letter drawn lighter is kept)."""
    g = im.convert('L')
    w, h = g.size
    px = g.load()
    dark = [max(255 - px[x, y] for y in range(h)) for x in range(w)]
    peak = max(dark, default=0)
    if peak < 64:
        return im
    inked = [x for x in range(w) if dark[x] > peak * .15]
    # Columns of ink, split where a gap is wider than half the line's height.
    groups, start = [], inked[0]
    for a, b in zip(inked, inked[1:]):
        if b - a > h // 2:
            groups.append((start, a))
            start = b
    groups.append((start, inked[-1]))
    while len(groups) > 1 and max(dark[groups[-1][0]:groups[-1][1] + 1]) < peak * .33:
        groups.pop()
    return im.crop((0, 0, min(w, groups[-1][1] + 1 + h // 8), h))
