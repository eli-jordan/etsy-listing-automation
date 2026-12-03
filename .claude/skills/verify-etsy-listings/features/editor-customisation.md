# Customisation and Samples

On a custom listing the Customisation tab sets up how each buyer's design is made: the questions the buyer answers, the style reference and brief the design agent follows, how many proofs each order gets and from which models, and the mockup the proof is shown on. Its Samples dock lets the seller try the setup: add a sample buyer (photo and answers), generate its proofs with the design agent, and open them in a lightbox.

## Sub-features

- `custom-questions` adds, edits and removes buyer questions (photo upload, text, choice).
- `custom-style` uploads, replaces or removes the style reference and edits the style brief.
- `custom-proofs` adds or removes proofs and picks each one's model (at most 4).
- `custom-proof-mockup` picks the template the proof is shown on.
- `samples-add` adds a sample with a photo (upload or drop) and answers.
- `samples-generate` generates the samples' proofs through the design agent, with a spending cap and an agent session link.
- `samples-lightbox` opens a sample's design or mockup full size.
- `samples-edit` edits or removes a sample.

## How to get to it (user POV)

- Open a custom listing and choose the `Customisation` tab.
- Choose `Edit in Customisation` on the design summary card in Variants.

## Driving it with verify.py

Preconditions:

- A fresh launch: `take-a-hike` has two questions (`Photo of your pet`, `Name on shirt`), two proofs and no samples or style reference. Generate runs through real T3 Code in a real run (minutes, real Kittl/Kie credit under the cap) and through the scripted agent in a `--fake` run (seconds).

- **Question.** Open `/listings/take-a-hike`, click `--css ".tabs .seg-opt" --text "Customisation"`, then `Add question`. Choose `Text` in radiogroup `Question type`, fill `Question the buyer sees` with `Favourite colour`, and choose `Save question`. `custom.questions` has three entries.
- **Proof.** Choose `Add proof`. `custom.proofs` has three entries; `Model for proof 3` is a select.
- **Style.** Upload a synthetic PNG with `verify.py browser upload --label "Upload a style reference" --file <png>`. `img "Style reference"` appears and `custom.style_reference` names a file in the listing folder. Fill `Style brief` and blur: `custom.brief` changes.
- **Proof mockup.** Once a style reference exists, the `Proof mockup` region offers the template picker. Choosing a template sets `custom.proof_mockup.template`.
- **Add sample.** In `complementary "Samples"`, choose `Add sample`. In dialog `Add sample`, fill `Sample name`, set the photo with `get_by_label("Photo for Photo of your pet").set_input_files(...)` (use `src/ui/design/assets/custom-orders/pet-golden-retriever.jpg`), fill the name answer and choose `Save sample`. `option "<name>"` shows `Not run`, and `listings/take-a-hike/samples/<id>/sample.json` exists.
- **Generate.** Choose `Generate`. The status reads `1 × 2 proofs` and `Agent session` appears. About 4s later `Open GPT Image 2 design` appears, and the sample folder holds two proofs.
- **Lightbox.** Choose `Open GPT Image 2 mockup`. The lightbox caption names the sample, model and colour; Escape closes it.
- **Proof.** Snapshot the dock before and after Generate, and list `samples/<id>/proofs/`.

## Gotchas

- In a `--fake` run the proofs are magenta key-colour placeholders. In a real run they are real designs from the custom-order-design skill, and the run's spend shows in doctor; design runs stop starting at $1.00.
- The style reference cannot be uploaded until the listing is named, and the Proof mockup section shows only once a style reference exists.
- `Generate` is disabled with no samples or while a run works. `Edit inputs` and `Remove` are disabled while a run works too.
- The spending cap (`Spending cap for this run`) must look like `0.60`.
- Removing a sample that a gallery image prints opens dialog `Remove <label>?` with `Remove sample`.
- On phones the form is a sheet, still `dialog "Add sample"`, and the proof mockup opens a `Proof mockup` screen.
