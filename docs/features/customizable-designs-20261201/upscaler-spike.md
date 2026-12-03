# Upscaler spike

Run 2026-12-03 for plan PR 16 (P9), over four spike-7 designs:

- `western-gpt-calico-cat-waffles` (GPT, 1536×2048, lettering);
- `western-nb-golden-retriever-v2` (NB, 1856×2304);
- `metal-nb-french-bulldog-v2` (NB, engraving with lettering);
- `metal-gpt-golden-retriever-v2key` (GPT, engraving).

**Result: `realesrgan-x4plus`.** `custom_designs.upscaler.model` now defaults
to it.

## Method

Each raw design (still on its magenta key) was upscaled 4× by each model, then
cut out with the unchanged `cut_out` into the 4500×5400 print canvas, the same
order fulfilment uses (technical design, *Print files and fulfilment*).

- **Baseline:** today's path, where `cut_out` enlarges the raw design with Lanczos.
- **Crops:** 360 px of the print canvas, about 1.2 inches at 300 DPI, shown 1:1
  on #1C1C1C and #EFE9DC. Each design was cropped at fine detail, at its
  lettering and at an outer edge where the cutout meets the key.
- **Measures:** mean gradient inside the solid artwork, the share of
  magenta-tinted pixels on the cutout edge (halo), and the skill script's
  semi-transparency share.

## Findings

1. **Upscayl's `digital-art-4x` is `realesrgan-x4plus-anime`.** Its `.param` and
   `.bin` (upscayl/upscayl at `6cfaf45b`) are byte-identical to the anime
   model in xinntao's release, so only two models were really compared.
2. **x4plus keeps engraving texture.** The hatching and the stipple in the eye
   stay as separate marks. The anime model joins stipple into blobs and
   smooths the speckle in the lettering into a painted look. Lanczos is soft
   and grey at print size.

   ![Engraving eye at print size: Lanczos, x4plus, x4plus-anime](upscaler-spike/engraving-eye.jpg)
   ![Lettering at print size: Lanczos, x4plus, x4plus-anime](upscaler-spike/lettering.jpg)

3. **Lines are crisp with both models.** Outlines and rope edges are equally
   clean, with no ringing.
4. **No halos.** No model left magenta on the cutout edge (0.0% edge share on
   all 16 cuts). The despill and erode handle the upscaled key as before.
5. **The semi-transparency share doesn't move.** The engraving designs read
   1.2–1.3% with every method, including Lanczos. It comes from downscaling fine
   hatching to 900×1080 for the measure (spike 7, finding 6), not from the
   upscaler. The western designs read 0.45–0.49%.
6. **Time on an RTX 3070 (Vulkan):** x4plus takes 18–23 s per design, anime
   7–9 s. Either is fine for a step that runs once per order.
7. **No CPU path.** `-g -1` is refused as "invalid gpu device" by both
   xinntao's binary and `upscayl-bin` 20251207. A machine without a Vulkan GPU
   can't upscale. That's the consequence ADR-0068 accepts: supply the print
   file with `design print-file`. A software Vulkan driver (SwiftShader,
   lavapipe) was not tried.

| Design | Method | Gradient | Semi-transparent | Gates |
|---|---|---|---|---|
| calico (GPT) | Lanczos | 54.3 | 0.45% | ok |
| | x4plus | 46.8 | 0.45% | ok |
| | anime / digital-art | 48.4 | 0.46% | ok |
| frenchie (NB, engraving) | Lanczos | 90.4 | 1.24% | 1.2% semi |
| | x4plus | 92.2 | 1.26% | 1.3% semi |
| | anime / digital-art | 91.8 | 1.27% | 1.3% semi |
| golden (GPT, engraving) | Lanczos | 114.6 | 1.17% | 1.2% semi |
| | x4plus | 117.3 | 1.15% | 1.2% semi |
| | anime / digital-art | 116.1 | 1.16% | 1.2% semi |

The golden retriever (NB, western) measured 31.7 to 33.7 with every method and
passed the gates. The gradient measure doesn't separate the methods: the print
canvas is smaller than any 4× output, and on the calico Lanczos scores highest
because its noise counts as edges. The decision rests on the crops.

## The pinned binary

xinntao/Real-ESRGAN release
[v0.2.5.0](https://github.com/xinntao/Real-ESRGAN/releases/tag/v0.2.5.0)
(2022-04-24), the newest ncnn-vulkan build. Each zip holds the binary and both
models. GitHub publishes no digests for these assets, so the SHA-256s below
were taken from downloads on 2026-12-03.

| Platform | Asset | SHA-256 |
|---|---|---|
| Windows x64 | `realesrgan-ncnn-vulkan-20220424-windows.zip` | `abc02804e17982a3be33675e4d471e91ea374e65b70167abc09e31acb412802d` |
| macOS (universal: x86_64, arm64) | `realesrgan-ncnn-vulkan-20220424-macos.zip` | `e0ad05580abfeb25f8d8fb55aaf7bedf552c375b5b4d9bd3c8d59764d2cc333a` |
| Linux x64 | `realesrgan-ncnn-vulkan-20220424-ubuntu.zip` | `e5aa6eb131234b87c0c51f82b89390f5e3e642b7b70f2b9bbe95b6a285a40c96` |

The model files are identical in all three zips:

| File | SHA-256 |
|---|---|
| `models/realesrgan-x4plus.param` | `35330ececcea33b6c397a72548e788d5d53becee4734c50b7fada36e89f10a86` |
| `models/realesrgan-x4plus.bin` | `713ee713b0353afaa27976f0563a64a5043bd70b9bd8936c2e26e25ebcdbcddf` |
| `models/realesrgan-x4plus-anime.param` | `2b8fb6e0ae4d2d85704ca08c119a2f5ea40add4f2ecd512eb7f4cd44b6127ed4` |
| `models/realesrgan-x4plus-anime.bin` | `fe01c269cfd10cdef8e018ab66ebe750cf79c7af4d1f9c16c737e1295229bacc` |

Also downloaded for the comparison, not pinned:

- `upscayl-bin-20251207-174704-windows.zip` from
  [upscayl/upscayl-ncnn](https://github.com/upscayl/upscayl-ncnn/releases/tag/20251207-174704),
  SHA-256 `1f0f65c5d2ade866555e2ac467d35952c35a47080a4060fe56a1ab028f67258a`,
  which matches GitHub's digest.
- `digital-art-4x.param` and `.bin` from upscayl/upscayl at
  `6cfaf45b2aae2847cba4f2313b57ca20a0ddd79c`.

`upscayl-bin` is a maintained fork with GitHub digests. It ships no models,
though, so it would need a second pinned download, and it added nothing here:
it has no CPU path either, and its digital-art model is the anime one.
