# Emuru in the browser (spike)

Emuru split for ONNX Runtime: `vae_encoder`, `text_encoder` (run once),
`cross_kv` (run once), `decoder_step` (one latent per call, self-attention
cache in and out), `vae_decoder`; `small.json` holds vae_to_t5, the start
vector and the padding token, which the loop applies itself.

```
python export_onnx.py ../ out/          # fp32, one folder per part
python quantize.py out/ q4/ 4           # or 8; 32 keeps fp32 (weights lifted only)
python check_onnx.py q4/ check-q4.png   # 6 fonts x 5 words, onnxruntime only
```

Measured on a 4-core CPU (6 Linux stand-ins for DejaVu Serif, Arial, Times,
Georgia, Courier, Verdana; style line with digits):

| weights | download | correct of 30 | s/word (CPU) |
|---|---|---|---|
| fp32 | 2.7 GB | 28 | 2.0 |
| 8-bit | 813 MB | 28 (same as fp32) | 9.7 (slow CPU kernel) |
| 4-bit | 477 MB | 28-29 | 1.4 |
