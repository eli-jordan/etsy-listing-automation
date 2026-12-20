# Customisation and Samples

On a custom listing the Customisation tab sets up how each buyer's design is made: the questions the buyer answers, the style reference and brief the design agent follows, how many proofs each order gets and from which models, and the mockup the proof is shown on. Its Samples dock lets the seller try the setup: add a sample buyer (photo and answers), generate its proofs with the design agent in the listing's one samples thread, and open them in a lightbox.

## Sub-features

- `custom-questions` adds, edits and removes buyer questions (photo upload, text, choice), each filling a placeholder.
- `custom-style` uploads (button or drop), replaces or removes the style reference and edits the style brief.
- `custom-proofs` adds or removes proofs and picks each one's model (at most 4).
- `custom-proof-mockup` shows the proof mockup as a summary row and changes it in the `Proof mockup` dialog.
- `samples-add` adds a sample with a photo (upload or drop) and answers.
- `samples-generate` generates the samples' proofs through the design agent, with a spending cap. Each Generate is a turn in the listing's samples thread, which `Agent session` links once it exists. A new proof replaces the same model's proof under the same id.
- `samples-lightbox` opens a sample's design or mockup full size.
- `samples-edit` edits or removes a sample.

## How to get to it (user POV)

- Open a custom listing and choose the `Customisation` tab.
- Choose `Edit in Customisation` (`Set up in Customisation` before anything is set up) on the design summary card above the tabs.

## Driving it with verify.py

Preconditions:

- A fresh launch: `take-a-hike` has two questions (`Photo of your pet`, `Name on shirt`), two proofs, proof mockup `flat-lay-01` and no style reference. A `--fake` run has no samples; a real run seeds sample `s1`, so there the counts below grow by one sample.
- Generate runs through real T3 Code in a real run (minutes, real Kittl/Kie credit under the cap) and through the scripted agent in a `--fake` run (seconds).
- Run the steps in this order: Generate before Add proof, since the run's status counts the proofs per order.

- **Regions.** Open `/listings/take-a-hike` and click `--css ".tabs .line-tab" --text "Customisation"`. The regions `Buyer questions`, `Style`, `Proofs per order` and `Proof mockup` show. With no style reference or sample proof, `Proof mockup` holds only the hint `Upload a style reference or add a sample to preview the proof mockup on it.`
- **Question.** Choose `Add question`. Choose `Text` in radiogroup `Question type`, fill `Question the buyer sees` with `Favourite colour` and `Fills` with `colour`, and choose `Save question`. `custom.questions` has three entries.
- **Style.** Upload a synthetic PNG with `verify.py browser upload --label "Upload a style reference" --file <png>`. In region `Style`, `img "Style reference"` appears with its thumbnail, and `custom.style_reference` names a file in the listing folder. Fill `Style brief` and blur: `custom.brief` changes.
- **Proof mockup.** Once the style reference is up, region `Proof mockup` reads `flat-lay-01 · Shown on the style reference, in the colour each buyer ordered · default position · Change mockup…`. Choose `Change mockup…`: dialog `Proof mockup` opens. Click the `marigold-shirt` row (`.loc-tmpl__head`), then `Use this mockup`. `custom.proof_mockup.template` becomes `marigold-shirt`. `Cancel` or Escape leave it unchanged.
- **Add sample.** In `complementary "Samples"`, choose `Add sample`. Dialog `Add sample` has `Sample name`, `1. Photo of your pet` and `2. Name on shirt` (both `Optional`). Fill `Sample name` (for example `Golden`), set the photo with `get_by_label("Photo for Photo of your pet").set_input_files(...)` (use `src/ui/design/assets/custom-orders/pet-golden-retriever.jpg`), fill `2. Name on shirt` and choose `Save sample`. In `listbox "Samples"`, `option "Golden"` shows `Not run`, and `listings/take-a-hike/samples/<id>/sample.json` exists.
- **Generate.** Choose `Generate`. Right after the click, `status` reads `1 × 2 proofs` (one sample, two proofs per order); it shows only while the run works (about 4s in `--fake`). Link `Agent session` appears, pointing at the listing's samples thread. Then `Open GPT Image 2 design` appears, `samples/<id>/proofs/` (`s1` in a `--fake` run) holds `v1.png` and `v2.png`, `samples/runs/thread.json` holds the thread and `samples/runs/<run>/run.json` the run.
- **Prefer.** Under the two proofs, buttons `Nano Banana 2.1 is preferred` and `Prefer GPT Image 2` carry `aria-pressed`. Choose `Prefer GPT Image 2`: it reads `GPT Image 2 is preferred`. They are disabled while a run works.
- **Lightbox.** Choose `Open GPT Image 2 mockup`. The caption names the sample, model and colour (`Golden · GPT Image 2 · mockup on Black`); Escape closes it.
- **Generate again.** Choose `Generate` once more. The new proofs keep the ids `v1` and `v2`, the replaced ones move to `samples/<id>/proofs/history/` (as `v1-<timestamp>.png` with its `.json`), and `thread.json` names the same thread as before.
- **Add proof.** Choose `Add proof`. `custom.proofs` has three entries; `Model for proof 3` is a select.
- **Proof.** Snapshot the dock before and after each Generate, and list `samples/<id>/proofs/` and its `history/`.

## Gotchas

- In a `--fake` run the proofs are placeholders and the scripted `t3` makes the thread link. In a real run they are real designs from the custom-order-design skill, the link opens the real thread in the run's T3 project, and the run's spend shows in doctor; design runs stop starting at $1.00.
- `Agent session` is a plain link: it shows only once the first Generate has started the thread, and opening it starts nothing.
- The style reference cannot be uploaded until the listing is named (`Name the listing to upload a reference.`). A failed upload or drop shows its reason as an alert under the drop zone.
- `img "Style reference"` appears twice (on the design summary card and in the Style region), so scope it to region `Style`.
- `Generate` is disabled with no samples or while a run works. `Edit inputs` and `Remove` are disabled while a run works too. `Edit inputs` moves the sample's proofs to `proofs/history/` and returns it to `Not run`.
- `Save question` stays disabled until the question has text, `Fills` is a valid unused key (`[a-z][a-z0-9_]*`), and a `Choice` question has an option.
- The scripted agent (`--fake`) always saves exactly two proofs (nano-banana-2.1, gpt-image-2), whatever the proof rows say.
- `Samples` names both a `listbox` and a `complementary`; scope by role.
- The spending cap (`Spending cap for this run`) takes a number with at most two decimals (`1`, `0.6`, `0.60`).
- Removing a sample that a gallery image prints opens dialog `Remove <label>?` with `Remove sample`.
- On phones the form is a sheet, still `dialog "Add sample"`, and the proof mockup opens a `Proof mockup` screen.
