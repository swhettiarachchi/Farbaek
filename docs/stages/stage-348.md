# Stage 348: a handwriting model for line codes, tested and not adopted

The owner agreed to install a small handwriting model on Farbaek's server to read line codes ("WF", "MW") on sketch close-ups. The approved plan built it only if an offline test on both real jobs showed it reads codes better than the Claude reads. It didn't. The decision and the evidence are ADR 0350.

## What was done

- **Vetted from the registries:**
  - `@huggingface/transformers` 4.3.2: Apache-2.0, no install script.
  - `onnxruntime-node` 1.30.0: MIT. Its CPU binaries are bundled, and its postinstall only fetches GPU extras.
  - `Xenova/trocr-small-handwritten` at a pinned revision: MIT, ONNX only. The int8 encoder and decoder are about 64 MB, each with a published hash.
  - The server image is Debian, so the runtime would have run there.
- **Installed outside the repository,** on D:, with install scripts off. The model files were downloaded and checked against their hashes, and loaded with remote loading off.
- **Tested on 14 code writings** from plan 2936's and plan 2933's sketches:
  - three kinds of crop, each turned along its line both ways round or in quarter turns;
  - every line code of the common list scored, with a free read beside it;
  - the truth taken from each crop by eye.

## Result

- **It said MW almost always:**
  - all 9 MW writings right;
  - 4 of 5 WF writings read MW with wide margins, including plan 2936's west side, the fault it was meant to fix, and its east side, which the reads had right;
  - the road's far side split.
- **Its free reads were English words.**
- **No-go** by the plan's rules. Nothing was added to Farbaek: no dependency, no image change, no code.
- **About 2.3 s per crop** on this PC.

## Next

- **Turn the check's close-ups of each code along its line, both ways round** (no new dependency), and ask which way up the writing reads. "MW" reads the same either way up; "WF" doesn't. Proposed to the owner as the next stage.
- The test (`D:\FarbaekWork\stage348`, with the real data) can be run again on any future candidate reader.
