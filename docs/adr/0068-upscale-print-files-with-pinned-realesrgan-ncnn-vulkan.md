# ADR-0068: Upscale print files with a pinned realesrgan-ncnn-vulkan

Status: accepted. First recorded 2026-12-02.

Generated designs are about 2K, roughly 120 real DPI on the print area, so the
approved design is upscaled before cutout. The app does this itself with
realesrgan-ncnn-vulkan, the Vulkan build of Real-ESRGAN that Upscayl wraps: a
self-contained binary that runs on the GPU, called through `CliHost`. It is
provisioned like restic: a pinned release with a SHA-256 per platform,
downloaded into the user directory, overridable by an environment variable.
The model is set in settings and chosen by a spike.

**Considered options.** Calling the `upscayl-bin` inside an installed Upscayl
would avoid a download but tie the app to another app's install path and
version. Kittl's upscaler keeps the step in an agent, while print files are
app work that must be repeatable. Python Real-ESRGAN needs PyTorch, a heavy
install with painful GPU setup on Windows.

**Consequences.** Print files depend on a Vulkan-capable GPU on the seller's
machine. A hand-made print file can still be supplied through
`etsy-listings design print-file`.

**Amended 2026-12-16.** Every design is upscaled and cut out when it is saved, not after
approval, and only that file is kept. Until then a proof stayed on its magenta key colour at
about 2K, and each reader cut it out for itself: mockups after enlarging it to the print canvas,
buyer proofs at its own size. The cutout trims two pixels off every edge, so at 2K it took a
fifth of the ink off a fine-lined design, and buyers would have been shown a weaker design than
the one printed. With one print-ready file there is nothing left to cut out, and what the buyer
approves is what prints.

It costs about half a minute per saved design, for samples and for versions no one picks too,
and a machine without a Vulkan GPU can no longer save a design at all. A hand-made print file can
still replace an approved one. The original is kept only as the design run's scratch, which
nothing in the app reads. Keeping it beside the print-ready file was considered and rejected:
a second file is what let readers differ.
