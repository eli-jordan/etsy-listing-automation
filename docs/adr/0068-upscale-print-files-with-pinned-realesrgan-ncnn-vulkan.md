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
