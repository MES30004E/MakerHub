# Third-party notices

Phase 2 uses the original MakerHub source and the dependencies pinned by `package-lock.json`. No implementation code or assets from the four reference applications were added. The licences and exact upstream revisions reviewed are in [Reference research](docs/REFERENCE_RESEARCH.md). The implementations in MakerHub use its existing Node, SQLite and React patterns. No upstream files were modified.

| Runtime package | Licence | Source |
| --- | --- | --- |
| React and React DOM 19.3.1 | MIT | [React source](https://github.com/facebook/react) |
| lucide-react 0.468.0 | ISC | [Lucide source and notices](https://github.com/lucide-icons/lucide) |
| Papa Parse 5.7.2 | MIT | [Papa Parse source](https://github.com/mholt/PapaParse) |
| Zod 4.6.7 | MIT | [Zod source](https://github.com/colinhacks/zod) |
| read-excel-file 9.3.34 | MIT · Copyright 2018 catamphetamine | [Workbook parser](https://gitlab.com/catamphetamine/read-excel-file) |
| fflate 0.8.4 | MIT · Copyright 2026 Arjun Barrett | [ZIP reader](https://github.com/101arrowz/fflate) |
| saxen 12.1.0 | MIT · Copyright 2012 Vopilovskii Konstantin and 2017–present Nico Rehwaldt | [XML parser](https://github.com/nikku/saxen) |
| Supabase Auth JS 2.121.0 | MIT · Copyright 2020 Supabase | [Auth JS package](https://www.npmjs.com/package/@supabase/auth-js/v/2.121.0) |

The package distributions carry their copyright and licence files. See the lockfile for direct and transitive dependencies including the Vite, TypeScript and Playwright toolchain. MakerHub does not redistribute the reference projects.

## Optional screenshot OCR

The separately provisioned worker uses Tesseract.js 6.0.1 and the `4.0.0_best_int` English and Simplified Chinese trained data from package versions 1.0.0. These are Apache-2.0 dependencies. The main app has no package dependency on these distributions. The synthetic screenshot fixtures are original test assets. [Tesseract.js 6.0.1](https://github.com/naptha/tesseract.js/tree/v6.0.1) · [Trained data](https://github.com/naptha/tessdata)
