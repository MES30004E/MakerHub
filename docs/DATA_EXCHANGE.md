# Spreadsheet migration and Notionary task export

## Local CSV workflow

Projects, inventory, purchases, BOMs and print jobs accept CSV imports and have CSV exports. The importer previews column mappings and checks each row against current records and validation rules. Correct fields in the CSV text area or in a copy of the original spreadsheet, preview again, then import selected rows. Import commits selected rows together. Undo is available in that import dialog while the records remain unchanged and unlinked. Protect CSV exports as private data. Formula-like fields are escaped on export for spreadsheet safety.

Each table has its own schema. For related records, use the relevant MakerHub UUIDs from exports in project, inventory, BOM, spool and reprint ID columns. Stock imports record opening quantities. Exported inventory quantity represents a point-in-time balance. Import it as opening quantity only when building a fresh workspace.

## 3D print planner mapping

The connected Google Sheets copy named **Morgan 3D Print Planner** was inspected read-only for its tab names and row-five headers. No data rows were copied or changed. The exact XLSX filename was absent from the approved workspace and personal Drive search.

Export or copy the desired tab to CSV and remove rows 1–4, the blank leading column and unused blank header columns. Keep column names unique. Map the headers in MakerHub as shown below. Preview a small selection first.

| Sheet | Import into | Useful mappings and decisions |
| --- | --- | --- |
| Print jobs | Print queue | Model / print → Print job name, Qty sets → Copies, Suggested material → Material, Preferred colour → Colour, Suggested batch → Batch label, Model file page → Model source URL, Actual cost (known SGD) → Actual completed cost. Map Plan grams (known) to Filament per copy only after confirming its units and dividing job totals by copies. |
| Filament stock | Inventory | Brand / range → Part name, Spool ID → Model / SKU, Material → Filament material, Colour → Colour, Remaining g → Opening quantity, SGD per g → Cost per unit. Add a Unit column with `g`. Use remaining grams to start from the current balance. |
| Design backlog | Projects | Project / item → Project name, Concept / scope → Description, Next action → Progress log. Match project status and priority to MakerHub’s labels. |
| Batches, Plate items, Filament usage and Model research | Review separately | Use batch labels, notes, model URLs and licence fields where information belongs to an individual print. Multi-sheet joins and plate placement are outside the CSV workflow. |

MakerHub’s manual cost estimate uses per-copy filament grams and print minutes, material price per kilogram, average watts and the electricity rate per kWh. Consumables, waste allowance and handling are per job. Actual fields can be recorded separately. A blank measurement stays unknown in the source data. Avoid mapping a blank or inferred sheet value as a completed measurement.

## Notionary

Download `/api/tasks/export` from the authenticated owner session. The version-1 JSON envelope has stable task and project UUIDs, title, duration in minutes, completion, priority, deadline, scheduled date, update timestamp and `source: "makerhub"`. Schedule and deadline are calendar dates. The export carries only task fields needed for the future integration.

For a later connector, use the tuple `(source, id)` for upserts. MakerHub owns the project, task text and completion state. Notionary owns time blocks chosen in its calendar. Connector acknowledgements should store the accepted MakerHub version. If an external edit to a MakerHub-owned field arrives, retain it only as a proposed change with review. Neither app should remove records on partial export or transient failure. Agree explicit deletion markers before enabling synchronisation.
