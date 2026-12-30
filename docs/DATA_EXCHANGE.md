# Spreadsheet migration and Notionary task export

## Local XLSX workflow

Open **Import CSV or Excel** in the destination collection. Choose the XLSX workbook, select a worksheet, and set its header row. Choose **Use worksheet** to stage the selected sheet as editable CSV. Preview it, review the mapped columns and flagged rows, and import only the selection. Undo is available from the import dialog while the records remain unchanged and unlinked.

The browser worker reads the workbook on your device. The server receives the selected worksheet's editable CSV when you preview or confirm it. Formula cells use their saved values. Open and save the workbook in its spreadsheet editor if those values need recalculation. A missing saved value stays blank in the preview. Import accepts workbooks up to 5 MiB and 24 sheets, with up to 500 usable rows per selection.

## Local CSV workflow

Projects, inventory, purchases, BOMs and print jobs accept CSV imports and have CSV exports. The importer previews column mappings and checks each row against current records and validation rules. Correct fields in the CSV text area or in a copy of the original spreadsheet, preview again, then import selected rows. Import commits selected rows together. Undo is available in that import dialog while the records remain unchanged and unlinked. Protect CSV exports as private data. Formula-like fields are escaped on export for spreadsheet safety.

Each table has its own schema. For related records, use the relevant MakerHub UUIDs from exports in project, inventory, BOM, spool and reprint ID columns. Stock imports record opening quantities. Exported inventory quantity represents a point-in-time balance. Import it as opening quantity only when building a fresh workspace. The purchases export has a `shares` column with any project split as JSON. Import ignores that column.

For a subassembly row, map `subassemblyOf` to an existing parent project UUID in the same workspace and `subassemblyQuantity` to the number of copies per parent. A blank copy count defaults to one. Import the parent first if necessary. Undo keeps an imported parent while another project uses it as a subassembly.

## 3D print planner mapping

The connected Google Sheets copy named **Morgan 3D Print Planner** was inspected read-only for its tab names and row-five headers. No data rows were copied or changed. The exact XLSX filename was absent from the approved workspace and personal Drive search.

The XLSX workflow suggests header row 5 and known field mappings for Print jobs, Filament stock and Design backlog. Filament stock defaults to grams when the worksheet has no Unit column. Check the preview before importing. For CSV, remove the first four rows and unused blank columns, then use the mappings below. The synthetic workbook under `tests/fixtures/workbooks` exercises the known layout.

| Sheet | Import into | Useful mappings and decisions |
| --- | --- | --- |
| Print jobs | Print queue | Model / print → Print job name, Qty sets → Copies, Suggested material → Material, Preferred colour → Colour, Suggested batch → Batch label, Model file page → Model source URL, Actual cost (known SGD) → Actual completed cost. Map Plan grams (known) to Filament per copy only after confirming its units and dividing job totals by copies. |
| Filament stock | Inventory | Brand / range → Part name, Spool ID → Model / SKU, Material → Filament material, Colour → Colour, Remaining g → Opening quantity, SGD per g → Cost per unit. Add a Unit column with `g`. Use remaining grams to start from the current balance. |
| Design backlog | Projects | Project / item → Project name, Concept / scope → Description, Next action → Progress log. Match project status and priority to MakerHub’s labels. |
| Batches, Plate items, Filament usage and Model research | Review separately | Use batch labels, notes, model URLs and licence fields where information belongs to an individual print. Use the normal fields to link records after individual worksheet imports. |

The inventory CSV includes measured spool metadata and calculated cost per gram. Print-job CSV includes its library model and recorded filament use. The model library CSV includes its source, licence, remix ancestry and JSON arrays for tags and collections. Use the workspace backup for model attachments and thumbnails.

MakerHub’s manual cost estimate uses per-copy filament grams and print minutes, material price per kilogram, average watts and the electricity rate per kWh. Consumables, waste allowance and handling are per job. Actual fields can be recorded separately. A blank measurement stays unknown in the source data. Avoid mapping a blank or inferred sheet value as a completed measurement.

## Notionary

Download `/api/tasks/export` from the authenticated owner session. The version-1 JSON envelope has stable task and project UUIDs, title, duration in minutes, completion, priority, deadline, scheduled date, update timestamp and `source: "makerhub"`. Schedule and deadline are calendar dates. The export carries only task fields needed for the future integration.

For a later connector, use the tuple `(source, id)` for upserts. MakerHub owns the project, task text and completion state. Notionary owns time blocks chosen in its calendar. Connector acknowledgements should store the accepted MakerHub version. If an external edit to a MakerHub-owned field arrives, retain it only as a proposed change with review. Neither app should remove records on partial export or transient failure. Agree explicit deletion markers before enabling synchronisation.
