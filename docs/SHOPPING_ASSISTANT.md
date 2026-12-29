# Shopping assistant

Open Shopping assistant in an owner workspace. Add screenshots or paste image files where the browser supports clipboard images. Each review holds up to eight PNG or JPEG screenshots. Uploads are capped at 8 MiB and 24 megapixels each. Evidence is deduplicated within the workspace. The screenshot budget is 64 MiB per workspace.

Choose a project and link a component requirement or BOM line. The review shows the selected variant, relevant requirements, existing stock and alternatives. Enter the number of packs and units per pack separately. The checkout price already includes adjustments. With a pack price, enter any shipping and discount in the listing currency. Foreign-currency estimates use the exchange rate you enter. Approving saves one `To order` item in Purchases. The purchase can link to an inventory item through a BOM line. Final order and receiving actions remain in the existing workflow.

The extractor uses labelled text and retains unknown values. Conflicting selected-variant lines need owner review. The controls let you correct fields and enter translations from verified sources. The battery and power-switch checks flag missing electrical evidence. An owner must confirm the actual datasheet before recording approval for these components.

## Local OCR

The app supports a configured native Tesseract binary with the `chi_sim` and `eng` training data. Set `MAKERHUB_TESSERACT` to its absolute path. The server uses a local subprocess with a timeout, workspace-backed queue, cancellation and up to three explicit attempts per review.

An opt-in alternative uses Tesseract.js. Install the engine outside the tracked source tree. These commands use a local private directory.

```sh
ocr_dir="$HOME/.local/share/makerhub-ocr"
mkdir -p "$ocr_dir/tessdata"
npm install --prefix "$ocr_dir" --ignore-scripts --save-exact \
  tesseract.js@6.0.1 @tesseract.js-data/eng@1.0.0 @tesseract.js-data/chi_sim@1.0.0
for lang in eng chi_sim; do
  cp "$ocr_dir/node_modules/@tesseract.js-data/$lang/4.0.0_best_int/$lang.traineddata.gz" "$ocr_dir/tessdata/"
done
MAKERHUB_OCR_PACKAGE_DIR="$ocr_dir" npm start
```

Set the environment variable on the server process. During recognition, the helper reads the two training files from the specified directory. Runtime OCR works without an external connection. Text entry and transcript parsing work with OCR disabled. The opt-in installation measured 74 MiB on the development machine. [Tesseract.js local installation](https://github.com/naptha/tesseract.js/blob/v6.0.1/docs/local-installation.md)

## Context export and retention

Use Prepare context to collect project notes, requirements, BOM rows, stock and alternatives. The default JSON excludes raw transcripts, order references and image content. It removes common labelled contact or address lines and redacts recognised contact patterns. Review free text and manually redact any separately downloaded screenshot before sharing it. Paste the returned proposal JSON into Import analysis, preview the validated fields and inspect them before saving. An imported result never approves a purchase.

Set Screenshot retention from the review list. A zero value keeps images until you remove them. Removing a review deletes its evidence references and leaves approved purchases in place. Standard workspace backups include the evidence database. Manage old backups separately.

## Synthetic benchmark

Run this command from the project directory with the opt-in OCR installation.

```sh
MAKERHUB_OCR_PACKAGE_DIR="$ocr_dir" node scripts/benchmark-purchase-ocr.mjs
```

A local Apple Silicon run used Tesseract.js 6.0.1 and four generated Chinese/English captures. The timings include a cold child process per screenshot.

| Fixture | Checks passed | Time |
| --- | ---: | ---: |
| Speaker pair | 3/4 | 495 ms |
| Metal momentary push button | 4/4 | 409 ms |
| KCD1 master switch | 4/4 | 402 ms |
| Lithium cell | 4/4 | 477 ms |

The speaker OCR missed Ω. The impedance stayed blank while the extracted 2 W, two items and S$1.075 per item passed. The KCD1 remained flagged for missing DC current. The lithium fixture kept capacity and energy separate and left voltage and discharge current blank. These fixtures measure controlled recognition and parsing. Real Pinduoduo images, screen recordings, iOS share-sheet handoff, GS65 throughput, PaddleOCR comparison and GS66 vision quality need their own qualification.
