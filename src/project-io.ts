// Reading files into a project: data URLs, .bide validation, image pages, and
// the page renderings sent to the export engine.
import {FabricImage,StaticCanvas,Group,type FabricObject} from 'fabric';
import {blankPage,uid,type Page,type Project} from './model';
import {Textbox,rasterizedText} from './text-appearance';
import {ensureDocumentFonts,documentEmbeddedFonts,bundledPdfFontError,isPdfDerivedText} from './fonts';
import {fontSupportsText} from './browser/engine';
import {hasBlending} from './browser/layer-utils';
import {needsRasterExport,rasterExportBounds} from './layer-style-render';

type PdfText={pdfFontData?:string;pdfFontFallback?:string;pdfFontBold?:boolean;pdfFontItalic?:boolean;pdfOriginalFont?:string;recognizedKey?:string};

export function readDataUrl(file:Blob){
 return new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result as string);reader.onerror=()=>reject(reader.error??new Error('Could not read the file.'));reader.readAsDataURL(file);});
}

// A parsed .bide project, checked before anything is restored from it.
export function parseProject(text:string):Project{
 const data=JSON.parse(text) as Project;
 if (data.version !== 1 || !Array.isArray(data.pages) || !data.pages.length || !data.sources || data.pages.some(p => !p.id || !p.canvas || !Number.isFinite(p.width) || !Number.isFinite(p.height) || p.width <= 0 || p.height <= 0 || p.width > 14400 || p.height > 14400)) throw new Error('This is not a valid bide project.');
 // Restored canvas images must be embedded, never fetched from the network.
 const validate = (value: unknown): void => { if (!value || typeof value !== 'object') return; for (const [key,v] of Object.entries(value)) { if (key === 'src' && typeof v === 'string' && !v.startsWith('data:image/')) throw new Error('Project images must be embedded.'); if (typeof v === 'object') validate(v); } };
 data.pages.forEach(p => validate(p.canvas));
 return data;
}

// A page holding one image file at its own size (at most 5000 px per side).
export async function imageFilePage(file:File):Promise<Page>{
 const image = await FabricImage.fromURL(await readDataUrl(file));
 const ratio = Math.min(1, 5000 / Math.max(image.width, image.height));
 image.scale(ratio);
 Object.assign(image, { id: uid(), name: file.name });
 const p = blankPage(image.width * ratio, image.height * ratio);
 p.name = file.name.replace(/\.[^.]+$/, '');
 if (/^image\/(png|jpeg|webp)$/.test(file.type)) p.file = { type: file.type, width: image.width, height: image.height };
 p.canvas = { objects: [image.toObject()] };
 return p;
}

// Every page rendered to SVG for the export engine. Unsupported embedded-font
// characters stop export so the user can choose a font explicitly; pages with
// blend modes are flattened to a PNG inside the SVG.
export async function exportPayload(current:Project,ocr?:Map<string,{text:string;left:number;top:number;width:number;height:number}[]>){
 const pages = [];
 for (const p of current.pages) {
  const c = new StaticCanvas(undefined, { width: p.width, height: p.height, backgroundColor: p.source ? '' : p.color });
  try {
   await ensureDocumentFonts(p.canvas);
   await c.loadFromJSON(p.canvas);
   // OCR edits over a PDF page: letters edits carry their new text, and so do text layers exported as pixels; other text layers made from OCR text are real text already.
   const edits=p.source?c.getObjects().flatMap(o=>{const t=o as FabricObject&{editedText?:string;recognizedKey?:string;ocrOriginalBounds?:{left:number;top:number;width:number;height:number};textRemoved?:boolean};if(typeof t.editedText!=='string'&&!(o instanceof Textbox&&t.recognizedKey?.startsWith('ocr:')))return [];const b=o.getBoundingRect();return [{text:t.editedText??(o instanceof Textbox&&rasterizedText(o)?o.text:undefined),left:b.left,top:b.top,width:b.width,height:b.height,original:t.ocrOriginalBounds,...(t.textRemoved?{removed:true}:{})}];}):[];
   const validateFonts=async(objects:FabricObject[],inheritedPdf=false)=>{for(const object of objects){const o=object as Textbox&PdfText,pdfDerived=inheritedPdf||isPdfDerivedText(o);if(o instanceof Textbox){if(o.pdfFontData&&o.fontFamily.startsWith('PDFfont-')&&!await fontSupportsText(o.pdfFontData,o.text))throw new Error('The embedded PDF font cannot draw some text. Remove unsupported characters or choose Font family explicitly before exporting. The font was not changed.');const reason=await bundledPdfFontError(o,pdfDerived);if(reason)throw new Error(reason);}if(object instanceof Group)await validateFonts(object.getObjects(),pdfDerived);}};
   await validateFonts(c.getObjects());
   // Layer styles and painted masks have no SVG form here: those layers go in as pixels.
   const objects=c.getObjects(),flattenBlends=hasBlending(objects);
   for(let i=0;i<objects.length;i++){
    const o=objects[i],scan=p.source&&o instanceof Textbox?o.rasterScale:undefined;if(!scan&&!needsRasterExport(o))continue;
    const b=rasterExportBounds(o);
    let left=Math.floor(b.left),top=Math.floor(b.top),width=Math.ceil(b.width)+1,height=Math.ceil(b.height)+1,k=Math.max(1,Math.min(3,Math.sqrt(16000000/Math.max(1,width*height))));
    // Text fitted over a scan goes in as pixels on the scan's own grid (Textbox.rasterScale):
    // drawn as in the editor, and a viewer at the scan's resolution has nothing to resample.
    if(scan){const t=o as Textbox,pad=t.fontSize*.3+(t.textSoftness??0)*4;k=scan;left=Math.floor((b.left-pad)*k)/k;top=Math.floor((b.top-pad)*k)/k;width=Math.ceil((b.left+b.width+pad-left)*k)/k;height=Math.ceil((b.top+b.height+pad-top)*k)/k;}
    c.backgroundColor='';const pixels=c.toCanvasElement(k,{left,top,width,height,filter:x=>x===o});
    const image=Object.assign(new FabricImage(pixels,{left,top,scaleX:1/k,scaleY:1/k,globalCompositeOperation:o.globalCompositeOperation}),{name:(o as {name?:string}).name});
    c.remove(o);c.insertAt(i,image);
   }
   c.backgroundColor = p.source ? '' : p.color;
   let svg = c.toSVG({ width: String(p.width), height: String(p.height), viewBox: { x:0,y:0,width:p.width,height:p.height } });
   if (flattenBlends) {
    const png = c.toDataURL({ format: 'png', multiplier: Math.min(2, 4096 / Math.max(p.width, p.height)) });
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}"><image href="${png}" width="${p.width}" height="${p.height}"/></svg>`;
   }
   pages.push({ width: p.width, height: p.height, source: p.source, index: p.index, svg, fonts:documentEmbeddedFonts(p.canvas), ocr:ocr?.get(p.id), forms:p.forms, edits:edits.length?edits:undefined });
  }
  finally { await c.dispose(); }
 }
 return { pages, title: current.name };
}
