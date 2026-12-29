"""Run the optional PaddleOCR benchmark on one generated fixture."""

from contextlib import redirect_stdout
from pathlib import Path
import json
import sys
from time import perf_counter


def read_fixture(models: Path, fixture: Path) -> dict:
    with redirect_stdout(sys.stderr):
        from paddleocr import PaddleOCR

        reader = PaddleOCR(
            text_detection_model_name="PP-OCRv5_mobile_det",
            text_detection_model_dir=str(models / "PP-OCRv5_mobile_det_infer"),
            text_recognition_model_name="PP-OCRv5_mobile_rec",
            text_recognition_model_dir=str(models / "PP-OCRv5_mobile_rec_infer"),
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            device="cpu",
            cpu_threads=2,
            enable_mkldnn=False,
        )
        started = perf_counter()
        result = next(iter(reader.predict(str(fixture))))
        inference_ms = round((perf_counter() - started) * 1000)
    return {"text": "\n".join(result.json["res"]["rec_texts"]), "inferenceMs": inference_ms}


if __name__ == "__main__":
    models_dir, fixture_file = map(Path, sys.argv[1:])
    print(json.dumps(read_fixture(models_dir, fixture_file), ensure_ascii=False))
