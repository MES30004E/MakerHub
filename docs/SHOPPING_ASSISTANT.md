# Shopping assistant

Open Shopping assistant in an owner workspace. Add screenshots or paste image files where the browser supports clipboard images. Each review holds up to eight PNG or JPEG screenshots. Uploads are capped at 8 MiB and 24 megapixels each. Evidence is deduplicated within the workspace. The screenshot budget is 64 MiB per workspace.

Choose a project and link a component requirement or BOM line. The review shows the selected variant, relevant requirements, existing stock and alternatives. Enter the number of packs and units per pack separately. The checkout price already includes adjustments. With a pack price, enter any shipping and discount in the listing currency. Foreign-currency estimates use the exchange rate you enter. Approving saves one `To order` item in Purchases. The purchase can link to an inventory item through a BOM line. Final order and receiving actions remain in the existing workflow.

Open **Screen recording** to choose a short MP4, MOV or WebM. The browser reads at most ten sample times from a clip up to 60 seconds and retains up to six visually distinct frames, subject to the eight-screenshot review limit. The recording may be up to 16 MiB and 8.3 megapixels. Short-lived screens can fall between samples. Upload screenshots directly for any screen the sampler misses or the browser cannot decode.

The owner can download or remove the private original. The workshop stores at most one original per review and 64 MiB of originals in total. If some frame uploads fail, select the same recording to resume. Removing the original preserves its already sampled frames and timestamps. Evidence retention applies to both originals and frames. The OCR worker receives the sampled screenshots; analysis still requires owner initiation and approval still requires owner review.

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

Open **How long to keep screenshots and recordings** below the review list. A zero value keeps screenshots and recordings until you remove them. Removing a review deletes its evidence references and leaves approved purchases in place. Standard workspace backups include the evidence database. Manage old backups separately.

## Synthetic benchmark

Run this command from the project directory with the opt-in OCR installation.

```sh
MAKERHUB_OCR_PACKAGE_DIR="$ocr_dir" node scripts/benchmark-purchase-ocr.mjs
```

Both engines processed the same four generated Chinese/English captures on Apple Silicon and used MakerHub's deterministic parser and quote logic. Each time includes a new child process, model initialisation and extraction. PaddleOCR uses CPU with two threads and reports inference separately.

| Fixture | Tesseract.js 6.0.1 | PaddleOCR 3.4.0 and PP-OCRv5 mobile |
| --- | ---: | ---: |
| Speaker pair | 3/4 in 448 ms | 4/4 in 2,139 ms |
| Metal momentary push button | 4/4 in 379 ms | 4/4 in 1,918 ms |
| KCD1 master switch | 4/4 in 364 ms | 4/4 in 2,012 ms |
| Lithium cell | 4/4 in 439 ms | 4/4 in 2,356 ms |

PaddleOCR recovered the speaker's Ω symbol, yielding 4 Ω alongside 2 W, two items and S$1.075 per item. Tesseract.js left impedance blank. Both flagged missing DC current on the master switch and kept lithium capacity and energy distinct. PaddleOCR reported 618–855 ms for inference alone. It emitted an optional ccache warning and a sandbox-denied sysctl warning before completing successfully. The first Paddle startup exceeded a 20-second harness limit. The comparative run used a bounded 60-second allowance per Paddle fixture and retained the normal Tesseract timeout.

For a repeat run, prepare an isolated Python 3.12 environment with `paddleocr==3.4.0`, `paddlepaddle==3.2.0` and `paddlex==3.4.3`. Download PaddlePaddle's published PP-OCRv5 mobile detection and recognition models and unpack them as `PP-OCRv5_mobile_det_infer` and `PP-OCRv5_mobile_rec_infer` beneath the same directory. The optional benchmark uses these local files. [Official detection models](https://www.paddleocr.ai/v3.3.0/en/version3.x/module_usage/text_detection.html) · [Official recognition models](https://www.paddleocr.ai/v3.3.0/en/version3.x/module_usage/text_recognition.html)

```sh
PADDLE_PDX_CACHE_HOME="$paddle_cache_dir" PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True HF_HUB_OFFLINE=1 \
  node scripts/benchmark-purchase-ocr.mjs --paddle "$paddle_env/bin/python" "$paddle_models_dir"
```

Use absolute paths for the Python environment and model directory. These fixtures measure a controlled combination of recognition, parsing and review checks. Real Pinduoduo captures and GS65 throughput need their own measurement. MakerHub still uses the optional lighter Tesseract provider at runtime.

## iPhone capture and handoff

Keep the normal upload as the entry point. In an owner review, use **Upload screenshots** or **Screen recording** to choose the capture. If a capture is unavailable in the browser picker, save it to Files first and choose it there. A PNG or JPEG screenshot remains the fallback for a recording that the browser cannot decode. The tested mobile viewport used Chrome; physical iPhone and MOV codec behaviour still need qualification.

The Safari web-app share-target issue is still open in WebKit. Apple Shortcuts can appear in the Share Sheet and accept Images, Media or Files, so a Shortcut that saves a capture locally before opening MakerHub is a candidate for a physical-device test. An automatic upload would also need a reviewed owner-authorisation flow and an approved private address. MakerHub ships the normal file picker. [WebKit Share Target issue](https://bugs.webkit.org/show_bug.cgi?id=194593) · [Apple Shortcuts share sheet](https://support.apple.com/en-gb/guide/shortcuts/apd163eb9f95/ios) · [Apple Shortcuts input types](https://support.apple.com/guide/shortcuts/input-types-apd7644168e1/ios)

## Optional local vision

With a trusted Ollama instance bound to loopback and `qwen3.5:9b` already installed, set `MAKERHUB_OLLAMA_PORT` to its local listener. Keep Ollama in local-only mode with `OLLAMA_NO_CLOUD=1`, and verify its startup log before sending any actual workshop evidence. The setting is opt-in. MakerHub uses a fixed loopback address and a fixed model, sends requests without tools, and follows no redirects. This adapter is for a native app process or a listener in its own network namespace. [Ollama local-only settings](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)

In a purchase review, select the screenshot or sampled frame and choose **Read selected screenshot with local vision**. Confirm its filename in the dialog. MakerHub sends that one image and extraction instructions. The review retains the returned original-language text, translation and structured suggestions for inspection. Its deterministic parser calculates pack quantities and costs from the visible values supplied by the worker. JSON structure validation checks required fields, type and length. Verify the model's reading against the image before approval. [Ollama vision API](https://docs.ollama.com/capabilities/vision) · [Ollama structured output API](https://docs.ollama.com/capabilities/structured-outputs)

A short version probe checks availability before sending the screenshot. If the listener is offline, the durable queue waits and checks again after 30 seconds without using an analysis attempt. A request that reaches the analysis stage has a two-minute deadline. Three analysis attempts per review are available across OCR and vision. Cancel queued or running work to resume manual review. Cancelling fences late results and closes MakerHub's request. The worker may already have received the screenshot. Local OCR can run for other reviews while vision is waiting.

### GS65 to GS66 preparation

Check the existing restriction with the account owner. If it already permits forwarding to the GS66 loopback Ollama port, reuse an approved pinned host alias with a loopback-only local forward. Its target should be limited to `127.0.0.1:11434` by the remote account or key policy. A shell, remote listening socket or agent forwarding is unnecessary. An approved invocation would use the following shape with the actual known-host alias. [OpenSSH client manual](https://man.openbsd.org/ssh) · [OpenSSH server policy](https://man.openbsd.org/sshd_config#PermitOpen)

```sh
ssh -NT -o BatchMode=yes -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:11435:127.0.0.1:11434 approved-gs66-alias
```

Configure `MAKERHUB_OLLAMA_PORT=11435` on the GS65 app process only after that path is authorised and tested. A shell-only restriction or a policy disallowing forwarding requires a separate decision from the account owner. No GS65 or GS66 host was contacted for this checkpoint. The local stub used for tests validates request shape and simulates outputs, so it provides no recognition accuracy or throughput measurements for Qwen.
