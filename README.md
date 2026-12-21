# bide — Browser Edition

A Photopea-inspired visual editor, PDF toolkit and documents workspace in one browser app. Editing and conversion run locally inside the browser. It needs no installed Office, LibreOffice, Python, extensions or conversion service.

**This is not full Photopea or iLovePDF feature parity.** See [FEATURES.md](FEATURES.md) for supported features and remaining work.

![Photo editor: layer style (drop shadow and outer glow) on a headline, with rulers and a guide](docs/screenshots/photo-editor.png)

| | |
|---|---|
| ![Editing text inside an image: the guest name was fixed with the image's own letters](docs/screenshots/image-text.png) | ![Magic wand selection of two areas, with the selection bar](docs/screenshots/selection.png) |
| **Edit text in images.** Detected lines are outlined; a typo in a screenshot ("Martinn") was fixed with the image's own letters. | **Selections.** Magic wand with Shift to add, plus Subject (AI), colour range, refine and layer masks. |
| ![Pen tool shape over a gradient, with the History panel](docs/screenshots/pen-history.png) | ![PDF MasterTool home with searchable PDF tools](docs/screenshots/pdf-tools.png) |
| **Pen, gradient and History.** A pen shape on a gradient layer; every step is named in History. | **PDF MasterTool.** Merge, split, compress, convert, sign, watermark and protect, all in the browser. |

Screenshots are generated from the app with `node scripts/readme-screenshots.mjs` (demo content only).

## Start on Windows

1. Get the [latest prebuilt bide-browser.zip](https://github.com/AOSPAndroid/Bide/releases/latest/download/bide-browser.zip) and extract the entire ZIP into a **new writable folder**. The app and conversion engines are already included. You should see a `site` folder beside the BAT files.
2. Use your existing **Node.js 22 or newer**. bide detects `C:\devhome\tools\node24\current\node.exe` or `node.exe` on PATH. With this ZIP, **Install Dependencies.bat is optional**: it only checks your installation and bundled files, with no downloads.
3. Double-click **launch bide.bat**. It starts the local server in the background and opens the editor in your default browser (use Edge or Chrome).

Keep the BAT files with their `scripts` and `site` folders. No Node runtime is downloaded or installed by bide. For a different Node location, set `BIDE_NODE` to the full path to `node.exe`; this overrides automatic detection. No administrator rights or system PATH changes are needed. The launcher reuses the running server, starting at port 8766 and choosing another local port if occupied. Logs and server state are in `.runtime`. The server runs until Windows shuts down; closing the browser does not stop it. No startup task or Windows service is installed.

The BAT files run directly through Node: **PowerShell and execution-policy changes are not needed.** Normal setup and launch never download dependencies. If the built app is missing, the launcher prints the ready-to-run ZIP link and stops.

GitHub's **Code → Download ZIP** creates a source folder such as `Bide-main`. A source build must be explicitly requested with `"Install Dependencies.bat" --build-source`; it needs npm packages and the browser Office runtime, which may require network access. Use the prebuilt release ZIP on a PC where proxy authentication blocks dependency downloads. Its root launchers run offline using your existing Node; the `source` folder is only for rebuilding.

The local edition works without internet after setup. A hosted edition needs only a browser and no Node runtime on the work PC; see [HOSTING.md](HOSTING.md). A public [bide demo](https://bide-demo.daaalil.chatgpt.site) is hosted with Sites. The demo includes the photo editor, PDF tools, Documents and AI OCR with original-letter editing. Hosted AI models download on demand, are checked against pinned SHA-256 hashes and cached when possible; images and PDFs stay in the browser. Office-to-PDF conversion is available only in the local download because the Office assets exceed the host's 25 MiB file limit. The previous `Setup.cmd` and `start bide.cmd` now forward to these BAT files.

## Share internally using IP:port

After setup, run **share bide.bat** on the hosting PC. It displays addresses such as `http://192.168.1.20:8786`. Send colleagues the address on your shared work network; their PCs only need Edge or Chrome. Keep the sharing window open and the host awake. Close the window or press Ctrl+C to stop sharing. For another port, run `"share bide.bat" 9090` from Command Prompt.

PDF and image editing runs over HTTP, but browsers may block downloads from HTTP addresses. **Use trusted HTTPS for team use: Office-to-PDF conversion on other PCs requires it**, because the browser Office engine uses shared memory. The sharing server supports HTTPS with an IT-issued certificate; see [HOSTING.md](HOSTING.md) for configuration, firewall guidance and troubleshooting. `launch bide.bat` continues to support Office conversion locally through localhost.

Every visitor has an independent workspace stored in their own browser. Sharing the app does not share documents or provide live collaboration. This is an internal static server without user accounts; use it on your trusted LAN/VPN, with no router port forwarding.

## Workspaces

The interface uses warm white panels, burnt-orange accents (`#C44C28`), graphite text (`#25272D`), and an original B monogram. The bide wordmark carries the tagline “Image & Document Editor”. Compact chrome gives the document most of the screen. The top row holds the workspace switcher (**Photo editor**, **PDF MasterTool**, **Documents**), the menus and **Find a tool** (Ctrl+K). The second row holds the document name, Open/Save/Export, undo/redo, the active tool's options and zoom. Tools sit in an icon rail on the left (hover for names and shortcuts); the page strip opens for multi-page documents or with **Pages** in the status bar; Properties, Layers and History are on the right.

Photo editor and PDF MasterTool share your current document, layers and undo history. The PDF home has searchable tools grouped under Organize, Convert, Edit and Security; **Continue editing** returns to the document. **Documents** makes e-invoices and opens PDF forms. Ctrl+K can also switch workspaces.

### E-invoices (Factur-X)

**Documents → New invoice** fills in your business details from the last invoice, numbers it in sequence (F-2026-0001, AV-2026-0001 for credit notes), and checks it as you type against EN 16931 and the French 2026 e-invoicing rules: SIREN and VAT number checksums, electronic address, invoicing frame (goods, services or both), VAT category and exemption reason, IBAN, due date, and the mandatory late-payment, €40 indemnity and discount mentions. Clicking a check jumps to its field.

**Issue and download Factur-X** freezes the invoice and saves a PDF/A-3 with the EN 16931 XML embedded (`factur-x.xml`), readable by people and by accounting software. Issued invoices can also be saved as UBL or CII XML, and corrected with a credit note that refers back to them. Standard, zero rated, exempt (including the VAT franchise, `VATEX-FR-FRANCHISE`), reverse charge, intra-EU and export lines are supported; deposits go in **Already paid**.

**Open an invoice** reads e-invoices you receive (Factur-X PDF, UBL, CII), checks them and keeps the original. A PDF without invoice data, or a photo of a paper invoice, is read with OCR into a draft listing what it could not find; check every field before issuing it.

bide creates and checks the invoice; sending it to a business client goes through your approved e-invoicing platform (*plateforme agréée*), which accepts Factur-X, UBL and CII. Invoices are kept in this browser; keep the downloaded files as your record.

## Editor

- Add text boxes; drag, resize and rotate using handles. Double-click to edit, or use the properties panel.
- Add images, rectangles, ellipses, lines, brush strokes and drawn/typed visual signatures. The **H** highlighter draws freehand curves with separate color, width and opacity controls; each stroke is an editable layer.
- Style text, colors, opacity, strokes and alignment. Crop images; adjust brightness, contrast and saturation; apply grayscale, sepia or invert.
- Order, rename, hide, lock, duplicate and group layers. Apply 16 blend modes on design pages, ellipse/rounded-rectangle shape masks, and image blur. Shift-click for multiple selection.
- Zoom from 10% to 800% using the toolbar percentage (type a value and press Enter), plus/minus buttons, Ctrl +/−, or Ctrl/Alt + mouse wheel. Ctrl+1 resets to 100%, Ctrl+0 fits the page. Wheel zoom keeps the pointer position anchored. Pan with Space, snap to page edges/center and undo/redo. Drag page thumbnails to reorder.
- Ctrl+K opens the command palette; Ctrl+O opens files; Ctrl+S saves a project; Ctrl+Shift+E exports; Ctrl+0 fits the page.
- **Selections:** marquee (M), lasso (L) and magic wand (W); Shift adds, Alt subtracts, Shift+Alt intersects. Select all, inverse (Ctrl+Shift+I), colour range, layer pixels and AI **Subject**; Refine feathers, expands, contracts or smooths. **Keep inside** / **Hide inside** make a paintable layer mask; **Remove background** (AI) masks the subject.
- **Layer styles:** drop shadow, inner shadow, outer/inner glow, stroke, colour and gradient overlays in the Properties panel.
- **Painting:** gradient (G), paint bucket (K) and mask brush (Q, Hide/Reveal) besides brush, highlighter and eraser.
- **Paths and canvas:** pen tool (P) with point editing; rulers (Ctrl+R) and guides dragged from them; crop (C) with straighten; Image size, Canvas size and Trim in the **Image** menu; skew fields and Perspective for layers; a **History** tab to jump to any step.

Basic 8-bit RGB PSD import preserves raster layer names, positions, opacity and supported blend modes. Complex documents use their saved composite preview with an explicit notice. PSD export writes the current design page as raster layers; text, groups and shapes are not native Photoshop objects. `.bide` retains the editable editor objects. PSB and 16/32-bit or non-RGB PSD files are not supported.

## Conversions

| Operation | Support |
|---|---|
| PDF editing | Editable overlays for text, shapes, images and visual signatures |
| Merge / split / extract / rotate | Combine and reorder pages; export ranges or separate PDFs in a ZIP |
| Numbering / watermarks | Editable text across selected pages, numbering templates and starting numbers |
| Crop PDF | Trim the current page boundary; reversible with Undo, not redaction |
| Unlock / protect PDF | Open with a known password; optional AES-256 encryption on PDF export |
| Compression | Lossless stream optimization; balanced/small presets downsample large opaque images |
| Office to PDF | DOC/DOCX, XLS/XLSX, PPT/PPTX, ODT/ODS/ODP and RTF through bundled browser WebAssembly |
| Images/text to PDF | PNG/JPEG/WebP, BMP/TIFF, SVG, TXT and Markdown as plain text |
| PDF to images | PNG/JPEG at 72, 144 or 300 DPI; SVG; ZIP download |
| PDF to Word/text | Reading-order text in DOCX or TXT, with page breaks |

Office uses the ZetaOffice/LibreOffice engine compiled for the browser. It loads on first use and converts document layouts, including tables and page geometry. Fonts and unsupported features can change appearance. DOCX, XLSX and PPTX have been exercised in the browser; older Office and OpenDocument formats use the engine's filters but have not all been individually tested.

Exports retain source text and vector artwork and bake visible annotations/fields into the page. **Interactive forms become static; bookmarks, internal links and existing digital signatures are not preserved.** External web/email links are retained. Visual signatures do not cryptographically sign a PDF.

## Projects and privacy

`.bide` projects embed original PDFs/images and editable layers. IndexedDB also autosaves the workspace. Save a project before clearing browser storage or moving computers. Original PDF sources are restored from the project on reload. Undo history is session-only.

No document uploads, analytics or conversion APIs are used. The website only serves application assets. Office uses an in-memory filesystem, with macro execution and external-link updates disabled during import. All fonts and engine files are bundled; no runtime CDN is needed.

## Scope and limitations

This is a working first version, not Photopea feature parity. Full PSD/PSB compatibility, painted masks, smart objects, raster selections, advanced retouching and certificate signing are not implemented. Existing PDF text cannot be directly rewritten or reflowed: text tools create overlays. PDF-to-DOCX extracts text rather than reconstructing page layouts. Scans require OCR for text extraction.

Rotation incorporates overlays into the PDF background; Undo restores them. Font exports use bundled Liberation Sans/Serif/Mono equivalents, so other families and unusual glyphs may substitute. Compression savings depend on the source; smaller presets reduce image quality. Page dimensions are points (72 per inch); use A4/Letter for documents. Large photo canvases are capped at a 5000-unit longest side. Password-protected PDFs prompt for a password on import. Unlocked workspace/project copies are unencrypted; passwords are not included in projects. Cropping hides off-page content and does not remove it. Pages containing blend effects rasterize on PDF/image export to preserve appearance, so their design text is no longer searchable in that export.

Office conversion needs HTTPS (or localhost) and cross-origin isolation response headers. The BAT launcher supplies the necessary local server configuration. Offline startup of the remotely hosted website is not implemented; the local BAT edition reads its assets from disk and works offline after setup.

## Phones

The web app works in phone browsers. Native iOS and Android apps are built with Capacitor from the same code; see [MOBILE.md](MOBILE.md).

## Development

```powershell
npm ci --ignore-scripts
npm run assets:office
npm run build:local
# dist/ is the complete local app.
npm run serve
npm test
```

For the hosted public website in `out/`, use `npm run build`. See [public website and search setup](docs/discovery.md) for domain, indexing and measurement configuration.

React, TypeScript and Fabric.js provide the editor. MuPDF WebAssembly handles PDF parsing/rendering/composition; PDFKit and SVG-to-PDFKit produce vector overlays with embedded fonts. ZetaOffice performs Office conversion in a separate browser worker. The earlier Python prototype remains for reference and is not used by the BAT launchers.

The tests cover import/render, source and accented overlay text, links, merge order, rotation, ranges, split, image/SVG/DOCX/TXT output, project integrity and blocked external SVG resources. Browser verification covers Word/Excel/PowerPoint conversion, text dragging/resizing, downloads and image compression. `THIRD_PARTY.md` records engine provenance and license locations.

bide is independent and is not affiliated with Photopea or iLovePDF. The repository retains its existing Apache-2.0 LICENSE; bundled components retain their own licenses, documented in THIRD_PARTY.md.

### Photo retouching

Select an image layer and use **M** (rectangle) or **L** (lasso), then **Ctrl+C / Ctrl+V** to paste the cropped pixels as a new layer. Move it with **V**, adjust Layers opacity, and use **Warp** for a nine-point grid deformation. **E** soft-erases the selected layer with configurable size and edge softness. Right-click a layer and choose **Merge Down**, or press **Ctrl+E**. PDF export is now **Ctrl+Shift+E**.

Use **S** for Clone Stamp or **J** for Healing Brush. **Alt-click** samples visible image/design artwork; drag to paint a separate patch layer. Healing preserves sampled texture while matching local destination color. It is basic color-matched healing, not content-aware reconstruction. Warp, erasing and merging rasterize the affected layers; Undo restores the originals. Merge Down requires two visible, unlocked Normal-blend layers. Clone/heal require an image/design page; PDF annotation layers can still be erased. Raster retouching is limited to 16 megapixels and warp to 4 megapixels.

The **Zoom tool (Z)** magnifies around the clicked point. **Alt-click** reverses its direction; drag right/left for smooth zoom. Choose + or - in its options bar, **100%** for actual size, or **Fit page**. Zoom stays between 10% and 800% and never changes the artwork.

### Design and layout tools

The Properties panel includes **Design & layout**: Phone, Tablet, Desktop, Presentation and Social artboard presets (each creates a page), six alignment controls, equal horizontal/vertical spacing, and one-click row/column arrangement with a chosen gap. Aligning one layer uses the page; multiple layers align within their combined bounds. Distribution needs three unlocked layers. Arrangement needs two. Changes support Undo. Rectangles have editable corner radius.

A configurable layout grid provides non-exporting guides. Named color swatches can be saved in the browser and applied to selected layers; they set fills without creating linked styles. Commands are searchable through Ctrl+K. This is a set of Figma-inspired design helpers, not Figma file import, nested frames, responsive Auto Layout, linked components or multiplayer editing.

### Stop bide

Double-click **Stop bide.bat** beside the launch BAT. It stops local and LAN-sharing servers started by this version from that same folder, including custom ports and HTTPS, without stopping other Node applications. Save your work and finish conversions/downloads first. Browser tabs remain open. Run `"Stop bide.bat" --no-pause` from scripts. It needs only the same installed Node used to launch bide; there are no downloads or PowerShell commands.

Servers already running from older versions have no stop control channel and must be closed separately (Ctrl+C in their sharing window, or restart Windows for an older detached local server). Install the updated ZIP in a new folder and use its launch/stop pair.

### Edit existing PDF and image text

When a page opens, bide automatically detects native horizontal PDF text. Hover over a detected text region and click it to start typing directly in the workspace. The selected original PDF text is removed from the working copy and replaced by a movable editable text layer. Other PDF content is preserved; Undo restores the source. Embedded TrueType/OpenType fonts with usable Unicode mappings are reused in the browser, .bide project and searchable PDF export. Missing/unusable fonts and unsupported new characters use a bundled substitute with an explicit notice. Font metrics, line wrapping, rotated text and complex PDF layouts may require manual adjustment. Exact font matching is not guaranteed for every PDF.

Images and scanned PDFs use bundled local OCR automatically on the active page. Small text is enlarged and dark-mode images are inverted before recognition; the status bar shows progress. Click a detected line to create editable text plus a separate background patch. Review OCR wording, suggested font, size, color and patch. Image files contain no original font metadata; textured backgrounds may require Clone/Healing tools. Use Rescan after changing the image, or Ctrl+K → Recognize text on current page. Turn off Edit detected text to work with artwork underneath. Esc deselects a text layer so other detected regions can be clicked. OCR assets are already included in the prebuilt ZIP; there are no runtime downloads or external OCR services.

OCR recognizes English and French together by default, including mixed-language pages. **OCR languages** in the detection bar adds German, Spanish, Italian, Dutch or Portuguese (all bundled, chosen per browser); fewer languages scan faster and misread less. Builds can bundle fewer with `OCR_LANGUAGES=eng,fra,deu npm run assets:ocr` (English and French are always included). **Bundled AI (offline):** **OCR engine: AI (PaddleOCR)** reads blurry screenshots and photos better and covers Latin-script languages without choosing them. **Replacement background: AI fill** rebuilds textured backgrounds (maps, photos, gradients) behind replaced text. With a Marquee or Lasso selection, **Remove with AI** fills the area from its surroundings as a new layer. **Sharpen with AI (2×)** in the image properties doubles a small or blurry image's resolution. **AI sharpen** enlarges small text before OCR. The models run in the browser. Where WebGPU offers a graphics card, text detection, sharpening, background removal and page flattening use it; text recognition, High accuracy detection, AI fill and object selection run on the CPU; on a CPU, AI fill takes about 10 s per area after a one-time ~10 s model load, and sharpening about half a second per 128-pixel tile. Source builds fetch the pinned models with `npm run assets:ai` (about 171 MB after build-time conversion of LaMa to float16 weights; the original 208 MB LaMa download is cached in node_modules/.cache).

**Edit with: Original letters** (default): clicking a detected line opens a text box; changes are rebuilt from the image's own letters, so the font, weight, size and sharpness match exactly (for example fixing a misspelt name). Letters missing from the line are borrowed from same-size text elsewhere on the page; if a letter appears nowhere, nothing changes and you can choose a font for that line, or **Redraw with AI** when AI letters are available. **AI letters** draws only the missing letters in the line's own lettering, reads them back, and uses them only if they say what was typed; it works on scans and on a PDF's own text (that line then becomes a picture, its new text stored for search and copy). It runs on this computer when the app carries the model (`npm run assets:emuru -- <export folder>`, 499 MB, see [tools/emuru-server/browser](tools/emuru-server/browser/README.md); best with WebGPU), and nothing is uploaded. Alternatively, set a server of your own in OCR settings; each use then says which server the line is uploaded to. **Find & replace** fixes a word or phrase on every detected line in one step. Choose **Edit with: New font** to turn a line into editable font text.

**Convert all** turns every detected line into crisp editable text in one step (Undo restores the image text), which sharpens a blurry screenshot. For single edits, bide compares candidate text with the original pixels at their actual resolution, using nearby words where possible. It automatically adjusts the closest available font, size, ink colour and fractional alignment; **Match blur** also fits softness instead of relying only on an edge threshold. Choosing an **OCR font** manually keeps that font; untick **Match blur** for crisp text. Low-confidence appearance matches retain the earlier estimate. **OCR scan: Thorough** adds a slower second pass for isolated labels such as buttons and badges. Regions below 70% confidence have a dashed amber outline: check their wording.

After a scan, bide compares the clearest recognized words with common fonts and pre-selects the closest match in **OCR font** (unless you already picked one); the status bar names it. It identifies the font family's style, not the exact original font, and works best on clean, confidently recognized text. Afterward use **Font family**. There are 80 offline font families, including Liberation Sans/Serif/Mono, Carlito and Caladea.

The 80 offline families include Inter, Roboto, Open Sans, Montserrat, Merriweather, Playfair Display, EB Garamond, Source Code Pro, Dancing Script and many more. Font menus are alphabetical. Use Ctrl+K and search a font name to apply it to selected text. The same fonts are available for OCR replacements and embedded PDF exports. Fonts load locally when selected. Available bold/italic faces are included; decorative families without those faces use synthetic styling.

To select pixels from the PDF itself, click the lock beside **Original PDF** in Layers (or **Unlock PDF as image** in the Marquee/Lasso toolbar). This converts only that page background to an editable image beneath your added layers. Original PDF text/vectors/links become pixels; Undo restores the source page. Use regular PDF text detection when you want to retain searchable text.
