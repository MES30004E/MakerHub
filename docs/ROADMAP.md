# MakerHub roadmap

This lists what to do next. [The feature matrix](FEATURE_MATRIX.md) records detailed status and evidence.

## Requests and pricing

The owner asked for these on 30 December 2026. They can be built and tested locally. The first is built. The rest are not started.

1. **Guest print requests.** Built locally, with no public access. A friend submits a request without an account, giving a name and optional contact details and budget, and follows it through a private link. Requester accounts stay optional.
2. **Flexible quotes.** Separate production cost from the price charged. Labour and design fees are optional and can be hourly, and a quote can be free, at cost, fixed or discounted. The friend accepts the quote before printing starts. Show estimated against actual cost.
3. **Manual payment records.** Record PayNow or cash payments, deposits and outstanding balances. MakerHub does not take payments.
4. **Project requests.** Friends ask for CAD, electronics or repair work, which can become a project. The owner has not decided whether to include this.
5. **Completion photos.** The owner chooses which photos of a finished print the friend can see.

Friends can only reach a guest form once a public route is approved. [The portal notes](CLOUD.md) describe what guests change there.

## Workshop applications

Also requested on 30 December 2026 and not started. The page and links can be built locally.

1. **Applications page.** Open Bambu Studio, FreeCAD, Onshape and Blender from MakerHub. Bambu Studio and FreeCAD would run on the GS65 once approved, Onshape is an external site and Blender stays on the Mac.
2. **Onshape links.** Attach Onshape document links to a project. Investigate embedding separately.
3. **Slicer results.** Copy print time and filament use from Bambu Studio into the print job and its quote. Entry is manual first; automatic import can follow.

## Local work within Phase 2

These gaps come from the feature matrix. They need no external service or hardware. The order is a suggestion for the owner to confirm.

1. Reuse one subassembly under several parent projects.
2. Compare a supplier's current offer with earlier purchase prices.
3. Suggest stock parts that match a requirement, using recorded values only and leaving the choice to the owner.
4. Extend inventory with hierarchical locations, lots, barcode scanning and bulk edits.
5. Add milestone templates and fuller project activity and expense tracking.

## Needs the owner or a device

- Import the original private workbook.
- Check iPhone screenshot sharing and recording formats.
- Measure Qwen vision accuracy on representative captures.

## Requires separate approval

- GS65 deployment and moving real workshop data.
- The GS66 vision worker connection.
- Streaming Bambu Studio and FreeCAD from the GS65 with the [LinuxServer Bambu Studio](https://docs.linuxserver.io/images/docker-bambustudio/) and [FreeCAD](https://docs.linuxserver.io/images/docker-freecad/) containers. Keep both owner-only on the private network: the FreeCAD image has no authentication by default, and the Bambu Studio page warns that its container has privileged access to the host. P2S networking and GS65 graphics performance are untested. Start each application only when needed, to save memory and power.
- A restricted folder shared between MakerHub and those applications, and NAS storage.
- Stripe-hosted Checkout, if manual payment records stop being enough. MakerHub must never handle card details, and only a verified webhook may mark a payment as received. Check Stripe's current age rules first: an owner under 18 may need a guardian involved.
- Real Google or Apple sign-in, hosted Supabase and the public request portal.
- Live Notionary synchronisation.
- Any publication, paid service or public endpoint. If MakerHub takes paid orders, check GitHub Pages' limits on commercial sites before hosting the request portal there.

## Undecided

These were discussed as part of the printer dashboard. The owner has not chosen or dropped them. They need MakerHub to read data from the P2S, which streaming Bambu Studio does not provide by itself, so printer access must be approved and tested first.

- Alerts when a print finishes or fails.
- Automatic print history, matched to the print queue and friends' requests.
- Automatic filament deduction where the printer's data is reliable. Stock changes currently need an explicit owner action, so this would need a rule change.
- A printer maintenance and usage log. Manual entry would not need printer access.
- Print failure detection with local AI on the GS66.

## Decided against

- **A MakerHub printer dashboard.** Bambu Studio will handle printer monitoring and control.
- **A built-in CAD editor.** Use FreeCAD, or link to Onshape documents from a project. Onshape's Free plan makes documents public, and its [Student plan](https://www.onshape.com/en/education/plans) is for educational purposes only, so check the terms before using it for paid work.
