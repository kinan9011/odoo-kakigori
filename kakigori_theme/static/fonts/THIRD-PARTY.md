# Third-party notices: bundled fonts

The Kakigori glass theme (`kakigori_theme`) ships 16 font families as local `woff2` files. Nothing is loaded from
a CDN, Google Fonts or any other origin at runtime (`tests/test_fonts.py` checks the files, the licenses and their sha256
against `MANIFEST.json`; the source scans in `tests/` forbid external URLs).

All families are licensed under the **SIL Open Font License 1.1** (OFL-1.1). The license text of each family is kept next to
its files (`<family>/LICENSE-OFL.txt`) and must stay with any redistribution of the fonts. The `woff2` files are the ones
distributed by the npm packages named below (variable fonts, already split into unicode ranges by their maintainers);
this module does not modify, rename or convert them. The OFL does not allow selling the fonts on their own: they are
bundled with this software, not sold separately.

| Family | Folder | Source package | License | Files | Size | Copyright (first notice of the license file) |
|---|---|---|---|---|---|---|
| DM Sans | `dm_sans/` | @fontsource-variable/dm-sans@5.3.0 | OFL-1.1 (`dm_sans/LICENSE-OFL.txt`) | 2 | 54 KiB | Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts) |
| Figtree | `figtree/` | @fontsource-variable/figtree@5.3.0 | OFL-1.1 (`figtree/LICENSE-OFL.txt`) | 2 | 30 KiB | Copyright 2022 The Figtree Project Authors (https://github.com/erikdkennedy/figtree) |
| Geist | `geist/` | geist@1.9.2 (Vercel Geist, npm package) | OFL-1.1 (`geist/LICENSE-OFL.txt`) | 6 | 280 KiB | Copyright (c) 2023 Vercel, in collaboration with basement.studio |
| IBM Plex Sans | `ibm_plex_sans/` | @fontsource-variable/ibm-plex-sans@5.3.0 | OFL-1.1 (`ibm_plex_sans/LICENSE-OFL.txt`) | 12 | 335 KiB | Copyright 2019 IBM Corp. All rights reserved. |
| Inter | `inter/` | @fontsource-variable/inter@5.3.0 | OFL-1.1 (`inter/LICENSE-OFL.txt`) | 2 | 130 KiB | Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) |
| Lato | `lato/` | @fontsource/lato@5.3.0 | OFL-1.1 (`lato/LICENSE-OFL.txt`) | 4 | 56 KiB | Copyright (c) 2010-2011 by tyPoland Lukasz Dziedzic (team@latofonts.com) with Reserved Font Name "Lato". Licensed under the SIL Open Font License, Version 1.1. |
| Manrope | `manrope/` | @fontsource-variable/manrope@5.3.0 | OFL-1.1 (`manrope/LICENSE-OFL.txt`) | 2 | 39 KiB | Copyright 2019 The Manrope Project Authors (https://github.com/sharanda/manrope) |
| Noto Sans | `noto_sans/` | @fontsource-variable/noto-sans@5.3.0 | OFL-1.1 (`noto_sans/LICENSE-OFL.txt`) | 12 | 691 KiB | Copyright 2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic) |
| Nunito Sans | `nunito_sans/` | @fontsource-variable/nunito-sans@5.3.0 | OFL-1.1 (`nunito_sans/LICENSE-OFL.txt`) | 2 | 58 KiB | Copyright 2016 The Nunito Sans Project Authors (https://github.com/Fonthausen/NunitoSans) |
| Onest | `onest/` | @fontsource-variable/onest@5.3.1 | OFL-1.1 (`onest/LICENSE-OFL.txt`) | 2 | 61 KiB | Copyright 2021 The Onest Project Authors (https://github.com/simpals/onest) |
| Open Sans | `open_sans/` | @fontsource-variable/open-sans@5.3.0 | OFL-1.1 (`open_sans/LICENSE-OFL.txt`) | 12 | 403 KiB | Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans) |
| Outfit | `outfit/` | @fontsource-variable/outfit@5.3.0 | OFL-1.1 (`outfit/LICENSE-OFL.txt`) | 2 | 46 KiB | Copyright 2021 The Outfit Project Authors (https://github.com/Outfitio/Outfit-Fonts) |
| Plus Jakarta Sans | `plus_jakarta_sans/` | @fontsource-variable/plus-jakarta-sans@5.3.0 | OFL-1.1 (`plus_jakarta_sans/LICENSE-OFL.txt`) | 2 | 48 KiB | Copyright 2020 The Plus Jakarta Sans Project Authors (https://github.com/tokotype/PlusJakartaSans) |
| Rubik | `rubik/` | @fontsource-variable/rubik@5.3.0 | OFL-1.1 (`rubik/LICENSE-OFL.txt`) | 8 | 166 KiB | Copyright 2015 The Rubik Project Authors (https://github.com/googlefonts/rubik) |
| Source Sans 3 | `source_sans_3/` | @fontsource-variable/source-sans-3@5.3.1 | OFL-1.1 (`source_sans_3/LICENSE-OFL.txt`) | 2 | 87 KiB | Copyright 2010-2020 Adobe (http://www.adobe.com/), with Reserved Font Name "Source" (upstream notice; the license copy of the npm package starts with "Google Inc." and has no copyright line) |
| Work Sans | `work_sans/` | @fontsource-variable/work-sans@5.3.0 | OFL-1.1 (`work_sans/LICENSE-OFL.txt`) | 2 | 84 KiB | Copyright 2019 The Work Sans Project Authors (https://github.com/weiweihuanghuang/Work-Sans) |

Total: 2.51 MiB (budget 4.0 MiB). The default family is **Geist**
(`GeistMono` is used for code).

Subsets: every family ships `latin` and `latin-ext`, normal style. Noto Sans, Open Sans and IBM Plex Sans also ship `cyrillic`,
`cyrillic-ext`, `greek` and `vietnamese` (normal) and the italic style of all six subsets; Rubik ships `cyrillic` and
`cyrillic-ext` (its package has no `greek` or `vietnamese` subset) and the italic style of `latin`, `latin-ext`, `cyrillic` and
`cyrillic-ext`. Each file is its own `@font-face` with the `unicode-range` of the package, so a browser fetches a subset
only when text uses it (`greek-ext` is not bundled). The licence text of the four packages is identical to the one kept here.

`MANIFEST.json` records every file with its size and sha256. Update it and this notice together when a font is added
or replaced.
