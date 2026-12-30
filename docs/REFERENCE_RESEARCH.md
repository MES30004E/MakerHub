# Phase 2 reference-code audit

The audit used GitHub's tree and commits APIs and selected source files from the pinned revisions below. It looked at domain models, workflow code, tests, API routing and licences. Paths are relative to each upstream repository.

## Part-DB

Reviewed [Part-DB-server at 3a2bb8b](https://github.com/Part-DB/Part-DB-server/tree/3a2bb8b3d344b0708072a9f286d2a9579b1a74b2), licensed [AGPL-3.0](https://github.com/Part-DB/Part-DB-server/blob/3a2bb8b3d344b0708072a9f286d2a9579b1a74b2/LICENSE). The application uses PHP, Symfony, Doctrine and API Platform.

- `src/Entity/Parts/Part.php`, `PartLot.php` and `StorageLocation.php` distinguish a documented component from stock lots and their storage hierarchy. `src/Entity/Parameters/PartParameter.php` and `src/DataTables/Filters/PartSearchFilter.php` give specifications a searchable representation. MakerHub already has component fields and a barcode identifier. Reusable specifications are now independent of a chosen stock part. Hierarchical locations, lot data and parametric search remain future work.
- `src/Entity/ProjectSystem/ProjectBOMEntry.php`, `src/Helpers/Projects/PlanProjectRequest.php` and `tests/Helpers/Projects/PlanProjectRequestTest.php` cover planned reservations within the available lots, including shared demand and handling of unknown stock. Planned builds were added in [f722205](https://github.com/Part-DB/Part-DB-server/commit/f722205922d4bc8836d18d645fffe44d1c128477). MakerHub keeps the existing atomic stock ledger and treats an unselected requirement as lacking a BOM part. A buildability forecast and lot expiry handling are deferred.
- `src/Services/LabelSystem/LabelBarcodeGenerator.php` handles label generation. The InfoProvider provider interface, AI extractor and document provider distinguish product data retrieval from applying it to a part. Their paths point to a useful provider boundary. The local review workflow will use independent code and retain evidence plus an explicit review decision.

Porting PHP code or mirroring its catalogue would add a second runtime, replication rules and AGPL obligations. MakerHub uses independent implementations. Connecting external product providers would need a supported provider contract and should stay optional.

## InvenTree

Reviewed [InvenTree at 1572eed](https://github.com/inventree/InvenTree/tree/1572eed44df1bf8cd03aa0281090731bf85ff542), licensed [MIT](https://github.com/inventree/InvenTree/blob/1572eed44df1bf8cd03aa0281090731bf85ff542/LICENSE), copyright InvenTree Developers. The application uses Python, Django and Django REST Framework.

- `src/backend/InvenTree/company/models.py` separates `ManufacturerPart`, `SupplierPart` and `SupplierPriceBreak`; the supplier part has a pack quantity. MakerHub previously stored one supplier and price on a stock record. It now has separate supplier variants with pack sizes, price breaks and original currencies, plus a stored quote on each planned purchase.
- `part/models.py` and `part/test_bom_item.py` expose `BomItem`, `BomItemSubstitute`, buildability and recursive requirements. MakerHub supports an alternative per BOM line and reusable specifications across projects. Its independent material plan uses cycle-checked single-parent subassemblies, multiplies nested required quantities and counts inventory once per item. Substitute allocation remains future work.
- `order/models.py` and `order/api.py` define receiving, including `receive_line_items` and locked line selection. The stock model defines recorded stock movements. `build/models.py`, `build/test_locking.py` and `stock/filters.py` illustrate locking and query-level filtering. The order file history was checked through [35c6223](https://github.com/inventree/InvenTree/commit/35c6223ea512e7614bdfd2d235abd6620473bd51). MakerHub continues to use its SQLite transaction and unique receipt references. Quote conversion is fixed-point arithmetic. Competing reservations, repeated receipt and safe quote replays have tests.

The Django implementations depend on their ORM and transaction semantics. MakerHub adopted the separation of product and supplier offer and implemented the arithmetic and persistence independently. Multi-allocation order lines, supplier price history across unrelated orders and bulk stock editing are future work.

## Spoolman

Reviewed [Spoolman at e004185](https://github.com/Donkie/Spoolman/tree/e0041855bc230ed8341b7d6fa3bb6aec12131037), licensed [MIT](https://github.com/Donkie/Spoolman/blob/e0041855bc230ed8341b7d6fa3bb6aec12131037/LICENSE), copyright Daniel Hultgren. The application uses Python, FastAPI, Pydantic and SQLAlchemy.

- `spoolman/database/models.py` separates `Vendor`, `Filament` and `Spool`. `spoolman/database/spool.py` handles measured gross weight and consumptions in operations such as `measure` and `use_weight`. A correction to transaction handling for NFC auto-creation appears in [ff56e75](https://github.com/Donkie/Spoolman/commit/ff56e752c01c1fa038900c74ba4c93a948aaa0f1).
- `spoolman/api/v1/spool.py` defines spool measurement and use operations. Integration tests `test_measure.py`, `test_use.py` and `test_tags.py` exercise measurements, balance changes and tag identity. MakerHub now records manufacturer, tare, nominal filament weight and purchase price on individual gram-based stock records. Owner scale readings and print-linked consumption use MakerHub's existing stock ledger. NFC tags remain future work.

A future adapter can use Spoolman's documented API after choosing which application owns the balance. P2S compatibility needs separate qualification. No printer integration was inherited from Spoolman.

## Manyfold

Reviewed [Manyfold at 7a2223e](https://github.com/manyfold3d/manyfold/tree/7a2223e10ec8db2f7f279d19adf51ae1006de258), licensed [AGPL-3.0](https://github.com/manyfold3d/manyfold/blob/7a2223e10ec8db2f7f279d19adf51ae1006de258/LICENSE.md). It uses Ruby on Rails with workers for file processing.

- `app/models/model.rb`, `collection.rb` and `model_file.rb` distinguish a model catalogue entry from its files, tags, collections and relationships. They expose source and licensing metadata, digests and render derivatives. `app/controllers/model_files_controller.rb` is the web boundary.
- `app/jobs/analysis/analyse_model_file_job.rb` separates hashing from heavier geometry work. The pinned file history runs through [7134e61](https://github.com/manyfold3d/manyfold/commit/7134e611bc70915cc659f163b9237ef934d99ea0). `spec/models/model_file_spec.rb` provides file behaviour examples. MakerHub has a searchable catalogue with tags, multiple collection labels, remix ancestry and source and licence information. It uses its existing scoped attachment versions and content digests. The independent browser preview renders bounded STL geometry and can save its current view as a thumbnail.

MakerHub uses its own storage and interface. No Manyfold code or assets were incorporated. The upstream [AI contribution policy](https://github.com/manyfold3d/manyfold/blob/7a2223e10ec8db2f7f279d19adf51ae1006de258/.github/CONTRIBUTING.md) was reviewed and no upstream contribution was made.

## Local extraction candidates

Reviewed PaddleOCR's [OCR pipeline](https://github.com/PaddlePaddle/PaddleOCR/blob/5cf92330404ea5860077b488557bdce2268e980e/docs/version3.x/pipeline_usage/OCR.md) and [benchmark methodology](https://github.com/PaddlePaddle/PaddleOCR/blob/5cf92330404ea5860077b488557bdce2268e980e/docs/version3.x/inference_deployment/others/benchmark.en.md), Apache-2.0. Mobile recognition models are a candidate for Chinese and English. Their published results do not measure this app's screenshot formats or the GS65. MakerHub compared local Tesseract.js with PaddleOCR and the official PP-OCRv5 mobile models on the same four synthetic captures. PaddleOCR recovered one additional tested rating and ran more slowly in cold local processes. No PaddleOCR library or weights ship with MakerHub. [Comparative results and commands](SHOPPING_ASSISTANT.md#synthetic-benchmark)

Ollama's [vision](https://docs.ollama.com/capabilities/vision) and [structured output](https://docs.ollama.com/capabilities/structured-outputs) APIs support sending images and a JSON schema to a local vision model. The MIT source revision [7da54c3](https://github.com/ollama/ollama/tree/7da54c38045dcf2113f5f97f639d78d302b15311) was inspected. MakerHub validates returned structure, keeps missing fields unknown and calculates prices independently. A loopback stub qualified the request and failure handling. Real Qwen performance and host connectivity remain unmeasured. Use an approved private endpoint or a separately authorised SSH local forward in a later qualification, with no public listener or worker shell commands.

## Bambu Studio and P2S

The local workflow uses Bambu Studio's supported file input. Its CLI documentation lists STL and 3MF inputs, project export as 3MF and export of slicing data. An owner can download a MakerHub attachment, open it in Bambu Studio, choose the matching P2S profile and enter the resulting time and filament estimates in the existing print job. Preserve the slicer output as the source for these estimates. [Bambu Studio CLI documentation](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage)

Bambu Lab describes Bambu Connect and vendor-authorised third-party integrations. A later adapter needs a version-specific P2S firmware and software compatibility check and a permitted vendor interface. This research used the vendor's material. A physical P2S connection and network job control remain unverified. [P2S reference](https://blog.bambulab.com/the-icon-redefined-meet-the-p2s-a-completely-reengineered-version-of-the-ultra-productive-p1-series/) · [Bambu Connect integration](https://blog.bambulab.com/updates-and-third-party-integration-with-bambu-connect/)
