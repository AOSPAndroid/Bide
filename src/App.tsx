import {isUncertain,fieldBox,closestTextRegion,doubtfulLetters,DOUBT,regionsAfterEdit,ocrScanStatus} from './ocr-regions';
import {imagePage,imageFormats,sameKindImage} from './image-export';
import {storedOcrLanguages,storeOcrLanguages} from './ocr-languages';
import TextDetectionBar,{defaultOcrSettings,type OcrSettings} from './TextDetectionBar';
import {searchableText,hasScannableContent,scanPageText,matchedDetectedTextbox,coverOcrText,aiRemoveSelection,aiSharpenImage,pageComposite,fitOneLine,pdfLineCells,pdfLinePicture} from './detected-text';
import SelectionBar,{ColorRangeDialog,type SelectionAction} from './SelectionBar';
import SelectedTextDialog,{type SelectedTextResult} from './SelectedTextDialog';
import {readSelectedText,sameReadablePage} from './read-selected-text';
import LayerStylePanel from './LayerStylePanel';
import Rulers,{GuideLayer,type Guides} from './Rulers';
import {ImageSizeDialog,CanvasSizeDialog,type Anchor as CanvasAnchor} from './CanvasDialogs';
import PerspectiveEditor from './PerspectiveEditor';
import HistoryPanel from './HistoryPanel';
import {historyLabel} from './history-labels';
import {penPathData,type Anchor as PenAnchor} from './pen-path';
import {effectDefaults,type EffectName,type LayerStyle} from './layer-effects';
import {createMask,combineMasks,invertMask,featherMask,growMask,smoothMask,colorRangeMask,maskOutline,maskBounds,maskArea,type Mask,type MaskOp} from './pixel-mask';
import {polygonMask,samplePage,scaledMask,maskedCutout,layerMaskFromPage,hasLayerMask,maskSize,blankLayerMask,invertLayerMask} from './selection-canvas';
import {planOcrReplacement,lettersNote,LetteringError,type OcrEdit} from './ocr-replace';
import type {LetterFace,AiLetters} from './detected-text';
import {aiLettersServer,aiDrawnWord,serverDrawer,wordsToDraw,serverHost,type Drawer} from './ai-letters';
import {readDataUrl,parseProject,imageFilePage,exportPayload} from './project-io';
import {EditTextDialog,InlineTextEdit,FindReplaceDialog,ProofreadDialog,findMatches,replaceText} from './TextEditDialogs';
import {Textbox} from './text-appearance';
import {unlockPdfPage} from './pdf-layer';
import {thumbnailScale,editorPreviewScale} from './render-budget';
import {useEffect,useLayoutEffect,useRef,useState,type Dispatch,type SetStateAction} from 'react';
import {Canvas,Rect,Ellipse,FabricImage,FabricObject,PencilBrush,Path,Group,ActiveSelection,filters,controlsUtils,util,Point} from 'fabric';
import {History as HistoryIcon,ArrowDown,ArrowUp,ArrowUpRight,Bold,Check,ChevronDown,Command,Copy,Download,Eye,EyeOff,FileImage,FileText,FolderOpen,GripVertical,ImagePlus,Italic,Layers,LockKeyhole,Maximize,Merge,Minus,MoreHorizontal,PanelLeftClose,PenLine,Plus,Redo2,Save,Scaling,Scissors,Search,Settings2,ShieldCheck,SlidersHorizontal,Sparkles,Square,Trash2,Type,Underline,Undo2,UnlockKeyhole,X} from 'lucide-react';
import {autosave,blankPage,demoProject,download,restoreLocal,safeName,uid,type Page,type Project} from './model';
import Signature,{placeInk,type Ink} from './Signature';
import {saveExport,zipFormats,zipFormatLabel} from './export-save';
import {engineHealth,restoreSources,importDocument,exportInBrowser,removePdfText,pagePreview,fontSupportsText,findPdfText,redactPdf,pdfFormFields,fillPdfField,sanitizePdf} from './browser/engine';
import {replacePdfText} from './browser/engine';
import PDFPreview from './browser/PDFPreview';
import {StampForm,CropForm,PasswordForm,type StampOptions,type CropMargins} from './DocumentTools';
import {selectPages} from './page-range';
import {blendModes} from './browser/layer-utils';
import Documents from './Documents';
import {clampZoom,fitZoom,fitMargin,markerColor} from './editor-tools';
import {attachTouchGestures} from './touch-gestures';
import {sizeCanvas} from './canvas-backing';
import {searchCommands,commandMetadata} from './command-search';
import WorkspaceNav from './WorkspaceNav';
import PhoneMenu from './PhoneMenu';
import ToolRail from './ToolRail';
import RetouchSource from './RetouchSource';
import {useDrawer,typingFirst} from './touch-ui';
import {IconButton,Field,ModalShell,ReleaseSlider} from './ui-kit';
import {type Workspace} from './WorkspaceDock';
import PdfWorkspace,{type PdfTool} from './PdfWorkspace';
import {PUBLIC_DEMO,SAAS_BUILD,HOSTED_BUILD,DOWNLOAD_URL} from './build-flags';
import {bundledFonts,systemFonts} from './font-catalog';
import {blankOf,caretAt,type Blank} from './form-blanks';
import {addFontFiles,restoreFonts,extraFonts} from './extra-fonts';
import {ensureFont,ensureDocumentFonts,bundledPdfFontError} from './fonts';
import {rectanglePoints,type SelectionPoint} from './selection-mask';
import {makeBrush,brushWidth,brushNames,type BrushKind} from './brushes';
import PageMenu from './PageMenu';
import WarpEditor from './WarpEditor';
import {type TextRegion,fallbackFont,sameFamily} from './text-regions';
import DesignTools,{type ColorStyle} from './DesignTools';
import {framePresets,layoutOffsets,type LayoutAction} from './design-layout';
import {pageRaster,trimRaster,rasterLayer} from './retouch-canvas';
import {detectTilt,tiltLabel,type Tilt} from './browser/straighten';
import {sheetSize} from './page-quad';
import {unwarpPixels} from './perspective';
import {burnRedactions} from './redact-canvas';
import {ocrMatchRect,selectedPdfMatches,type Rect as PageRect} from './redaction';
import {sanitizeProjectSources,remainingForms} from './project-redaction';
import RedactDialog,{type RedactionHit} from './RedactDialog';
import {AdjustmentLayer,isAdjustment} from './adjustment-layer';
import {adjustmentDefaults,adjustmentLabels,type Adjustment} from './adjustments';
import AdjustmentPanel from './AdjustmentPanel';
import FormPanel,{FormOverlay} from './FormPanel';
import {newField,type FormField,type FormFieldType,type PdfFormField} from './forms';
import {createRetouchController} from './retouch-controller';
import {useWorkspaceTools} from './workspace-tools';
import {discoveryTool,opensFirstInvoice} from './discovery';
import {setMeasurementTool,trackMeasurement} from './measurement';

import {TOOLS,type Obj,type Tool,type PaletteAction,type Modal} from './editor-types';
import {attachCanvasEvents,type SelectionRegion} from './canvas-events';
import {editorCommands} from './editor-commands';

export default function App() {
  const [entryTool,setEntryTool] = useState(()=>discoveryTool(window.location.search));
  // The Photo editor, where text is detected and edited, opens first everywhere;
  // a link to one PDF tool (?tool=compress-pdf…) opens the PDF tools.
  const [view, setView] = useState<Workspace>(()=>opensFirstInvoice(window.location.search) ? 'documents' : entryTool ? 'pdf' : 'photo');
  useEffect(()=>{setMeasurementTool(entryTool || (view==='documents' ? 'other' : 'edit'));trackMeasurement('editor_opened');},[]);
  const [pdfHome, setPdfHome] = useState(true);
  const documentView = useRef<'photo'|'pdf'>(view==='pdf'?'pdf':'photo');
  const [project, setProject] = useState<Project>(demoProject);
  const projectRef = useRef(project); projectRef.current = project;
  const [pageId, setPageId] = useState(project.pages[0].id);
  const pageIdRef = useRef(pageId); pageIdRef.current = pageId;
  const page = project.pages.find(p => p.id === pageId) || project.pages[0];
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const canvas = useRef<Canvas | null>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const artboard = useRef<HTMLDivElement>(null);
  const zoomAnchor = useRef<{x:number;y:number;screenX:number;screenY:number}|null>(null);
  const fittedPage = useRef('');
  const [ready, setReady] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const loading = useRef(false);
  // A signature waits for the selected page's actual canvas load, not its DOM.
  const canvasLoad = useRef<Promise<boolean>>(Promise.resolve(false));
  const canvasLoadError = useRef<Error|null>(null);
  const signaturePlacement = useRef<{target:Canvas;pageId:string;load:Promise<boolean>}|null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const toolRef = useRef(tool); toolRef.current = tool;
  const [zoom, setZoom] = useState(0.72);
  const [zoomOutMode,setZoomOutMode]=useState(false);
  const zoomOutRef=useRef(zoomOutMode);zoomOutRef.current=zoomOutMode;
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const [selected, setSelected] = useState<Obj | null>(null);
  const [, refresh] = useState(0);
  const [color, setColor] = useState('#25272d');
  const colorRef = useRef(color); colorRef.current = color;
  const textFont = useRef('Arial');
  const fontRequest = useRef(0);
  const [brushSize, setBrushSize] = useState(4);
  const [brushKind, setBrushKind] = useState<BrushKind>('round');
  const [brushOpacity, setBrushOpacity] = useState(100);
  // The active selection: a polygon (marquee, lasso) and/or a pixel mask (wand,
  // AI subject, colour range, combined selections). `id` is the target layer.
  const [region,setRegion] = useState<SelectionRegion|null>(null);
  const regionRef=useRef(region);regionRef.current=region;
  useEffect(()=>{if(!['marquee','lasso','hand','zoom'].includes(tool))setRegion(r=>r?.readOnly?null:r);},[tool]);
  const pageRef=useRef(page);pageRef.current=page;
  const [selectMode,setSelectMode]=useState<MaskOp>('replace');const selectModeRef=useRef(selectMode);selectModeRef.current=selectMode;
  const [wand,setWand]=useState({tolerance:32,contiguous:true,antiAlias:true,allLayers:true});const wandRef=useRef(wand);wandRef.current=wand;
  const [colorRange,setColorRange]=useState<{sample:ImageData;id:string;before:typeof region}|null>(null);
  // Painting tools: the gradient runs from the drawing colour to the second colour.
  const [secondColor,setSecondColor]=useState('#ffffff');
  const [gradient,setGradient]=useState({type:'linear' as 'linear'|'radial',toTransparent:false,opacity:100});
  const [bucket,setBucket]=useState({tolerance:32,contiguous:true,antiAlias:true,allLayers:true,opacity:100});
  const [maskBrush,setMaskBrush]=useState({reveal:false,size:40,softness:50,opacity:100});
  const paintRef=useRef({secondColor,gradient,bucket,maskBrush});paintRef.current={secondColor,gradient,bucket,maskBrush};
  // Pen tool: anchors being placed (a ref for the canvas handlers, state to draw them).
  const penRef=useRef<{anchors:PenAnchor[];dragging:boolean}|null>(null);
  const [penPreview,setPenPreview]=useState<{anchors:PenAnchor[];cursor?:SelectionPoint}|null>(null);
  const [pen,setPen]=useState({fill:false,strokeColor:'#25272d',strokeWidth:2});const penSettings=useRef(pen);penSettings.current=pen;
  const editingPath=useRef<{path:Path;controls:FabricObject['controls']}|null>(null);
  // Crop tool: the rectangle to keep and a straightening angle.
  const [crop,setCrop]=useState<{rect:{left:number;top:number;width:number;height:number};angle:number}|null>(null);
  const cropRef=useRef(crop);cropRef.current=crop;
  const [showRulers,setShowRulers]=useState(()=>{try{return localStorage.getItem('bide-rulers')!=='hidden';}catch{return true;}});
  const [showGuides,setShowGuides]=useState(true);
  const [sidePanel,setSidePanel]=useState<'layers'|'history'>('layers');
  const historyLabels=useRef<{past:string[];future:string[]}>({past:[],future:[]});
  const selectionTarget=useRef<string|null>(null);
  const [eraserSize, setEraserSize] = useState(28);
  const [textRegions,setTextRegions]=useState<TextRegion[]>([]),[textScanStatus,setTextScanStatus]=useState(''),[textScanRevision,setTextScanRevision]=useState(0),[showDetectedText,setShowDetectedText]=useState(true);
  // undefined until the model pack check finishes, so the first scan already uses the right engine.
  const [aiReady,setAiReady]=useState<boolean>();
  useEffect(()=>{void import('./browser/ai').then(m=>m.aiAvailable()).then(setAiReady);},[]);
  const [textEdit,setTextEdit]=useState<TextRegion|null>(null),[findOpen,setFindOpen]=useState(false),[proofOpen,setProofOpen]=useState(false),[tilt,setTilt]=useState<{pageId:string;tilt:Tilt}|null>(null),[redactOpen,setRedactOpen]=useState(false);
  // Glyph boxes of the letters the recognizer was unsure of, for underlines.
  const doubtMarks=(r:TextRegion)=>(r.glyphs??[]).filter(g=>g.p!==undefined&&g.p<DOUBT);
  const [ocr,setOcr]=useState<OcrSettings>(()=>({...defaultOcrSettings,languages:storedOcrLanguages()}));
  const ocrFontChosen=useRef(false);
  const [selectedTextRead,setSelectedTextRead]=useState<SelectedTextResult>({pending:false,status:'',text:'',error:''});
  const selectedTextJob=useRef<{controller:AbortController;page:Page;target:Canvas}|null>(null);
  // Every OCR region of each page's first scan, for the page ink level: later
  // scans omit lines already converted, which may be the ones that set it.
  const pageOcrRegions=useRef(new Map<string,TextRegion[]>());
  // Why the open text edit could not keep the original letters (shown in its dialog).
  const [textEditRefusal,setTextEditRefusal]=useState(''),[textDraft,setTextDraft]=useState<string|undefined>(),refusalSeen=useRef('');
  const refuse=(why:string)=>{refusalSeen.current=why;setTextEditRefusal(why);};
  // The dialog, opened on a line (with the text typed so far, and why it could not be applied).
  const openTextEdit=(region:TextRegion|null,{draft,refusal=''}:{draft?:string;refusal?:string}={})=>{setTextDraft(draft);setTextEditRefusal(refusal);setTextEdit(region);};
  // The size of the AI letters model when this copy of the app carries it (asked once a line is refused).
  const [aiHere,setAiHere]=useState<number>();
  useEffect(()=>{if(textEditRefusal&&aiHere===undefined)void import('./browser/emuru').then(m=>m.emuruSize()).then(setAiHere).catch(()=>{});},[textEditRefusal]);
  const [inlineEdit,setInlineEdit]=useState<{region:TextRegion;caret:number}|null>(null);
  // A line typed in where it stands is applied as from the dialog; when it
  // cannot be, the dialog opens with the text typed and the reason.
  const applyInline=async(region:TextRegion,text:string)=>{refusalSeen.current='';
    // While the page reloads after an edit, an edit would be dropped: it waits, and what was typed is kept if the page cannot open.
    if(loading.current&&!await canvasLoad.current.catch(()=>false)){setInlineEdit(null);openTextEdit(region,{draft:text});return;}
    try{await editRegionText(region,text);}finally{setInlineEdit(null);}if(refusalSeen.current)openTextEdit(region,{draft:text,refusal:refusalSeen.current});};
  // The fields of a page's layers as an OCR edit left them (and as they were
  // before it), so the edit, Undo and Redo show them again without a rescan.
  // Keyed by the layer list itself: any other change to the page makes a new one.
  const keptRegions=useRef(new WeakMap<object,TextRegion[]>()),scanSettings=useRef('');
  const layersOf=(state:Project,id:string)=>state.pages.find(p=>p.id===id)?.canvas;
  const keepRegions=(state:Project,id:string,regions:TextRegion[])=>{const layers=layersOf(state,id);if(layers)keptRegions.current.set(layers,regions);};
  // An explicit rescan reads the page again whatever is kept.
  const rescanText:Dispatch<SetStateAction<number>>=v=>{const layers=layersOf(projectRef.current,pageIdRef.current);if(layers)keptRegions.current.delete(layers);setTextScanRevision(v);};
  const pendingTextEdit=useRef<string|null>(null);
  const pendingLayerSelection=useRef<string|null>(null);
  const [layoutGrid,setLayoutGrid]=useState(false),[gridSize,setGridSize]=useState(8),[layoutGap,setLayoutGap]=useState(16);
  const [colorStyles,setColorStyles]=useState<ColorStyle[]>(()=>{
    const defaults=[{name:'bide orange',color:'#c44c28'},{name:'Graphite',color:'#25272d'},{name:'White',color:'#ffffff'}];
    try{
      const value=JSON.parse(localStorage.getItem('bide-color-styles')||'null');
      if(Array.isArray(value)){
        const styles=value.filter(s=>typeof s?.name==='string'&&typeof s?.color==='string'&&/^#[0-9a-f]{6}$/i.test(s.color)).slice(0,24);
        // Migrate only the old factory palette; keep every user-created palette.
        const factory=[['Barclays blue','#00aeef'],['Navy','#00395d'],['White','#ffffff']];
        if(styles.length===factory.length&&styles.every((s,i)=>s.name===factory[i][0]&&s.color.toLowerCase()===factory[i][1]))return defaults;
        return styles;
      }
    }catch{}
    return defaults;
  });
  function storeColorStyles(styles:ColorStyle[]){setColorStyles(styles);try{localStorage.setItem('bide-color-styles',JSON.stringify(styles));}catch{notify('Color styles could not be saved in this browser.');}}
  const [retouchSize,setRetouchSize]=useState(36);
  const [softness,setSoftness]=useState(24);
  const [retouchOpacity,setRetouchOpacity]=useState(100);
  const retouchTarget=useRef<Obj|null>(null);
  const retouch=useRef<ReturnType<typeof createRetouchController>|null>(null);
  const retouchSettings=useRef({tool,pageId,width:page.width,height:page.height,pdf:!!page.source,size:36,softness:24,opacity:100,target:null as Obj|null});
  retouchSettings.current={tool,pageId,width:page.width,height:page.height,pdf:!!page.source,size:tool==='eraser'?eraserSize:retouchSize,softness,opacity:retouchOpacity,target:retouchTarget.current};
  const [warp,setWarp]=useState<{source:HTMLCanvasElement;left:number;top:number;target:Obj;pageId:string;mode?:'perspective'}|null>(null);
  const [layerMenu,setLayerMenu]=useState<{id:string;x:number;y:number}|null>(null);
  function openLayerMenu(o:Obj,x:number,y:number){
    const c=canvas.current;if(!c)return;
    const active=c.getActiveObject();if(active instanceof Textbox&&active.isEditing)active.exitEditing();
    c.setActiveObject(o);c.isDrawingMode=false;c.requestRenderAll();syncSelection();setTool('select');
    setLayerMenu({id:o.id!,x:Math.max(8,Math.min(x,innerWidth-260)),y:Math.max(8,Math.min(y,innerHeight-Math.min(540,innerHeight-16)))});
  }

  const copyPending=useRef<Promise<Obj>|null>(null);
  const clipboardPatch=useRef(false);
  const [highlightColor, setHighlightColor] = useState('#ffe066');
  const [highlightSize, setHighlightSize] = useState(22);
  const [highlightOpacity, setHighlightOpacity] = useState(38);
  const [layers, setLayers] = useState<Obj[]>([]);
  const [modal, setModal] = useState<Modal>(null);
  const [placingSignature,setPlacingSignature] = useState(false);
  useEffect(()=>{if(modal!=='signature'){signaturePlacement.current=null;setPlacingSignature(false);}},[modal]);
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState('');
  const [commandIndex, setCommandIndex] = useState(0);
  const [menu, setMenu] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState<{text:string;action?:{label:string;run:()=>void}}|null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const openedByUser = useRef(false);
  const [initializing, setInitializing] = useState(true);
  const [health, setHealth] = useState({ ok: false, office: false });
  const [format, setFormat] = useState('pdf');
  const [compression, setCompression] = useState('lossless');
  const [range, setRange] = useState('');
  const [protect, setProtect] = useState(false);
  const [searchable, setSearchable] = useState(false),[keepForms,setKeepForms]=useState(false),[pdfFields,setPdfFields]=useState<PdfFormField[]>([]);
  const [exportPassword, setExportPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [passwordPrompt, setPasswordPrompt] = useState<{ name: string; incorrect: boolean; resolve: (password: string | null) => void } | null>(null);
  const [importNotice, setImportNotice] = useState('');
  const [dpi, setDpi] = useState(144);
  const [newWidth, setNewWidth] = useState(595);
  const [newHeight, setNewHeight] = useState(842);
  const [newName, setNewName] = useState('Untitled document');
  const [snap, setSnap] = useState(true);
  const snapRef = useRef(snap); snapRef.current = snap;
  const [leftOpen, setLeftOpen] = useState(false);
  // The page strip opens by itself for multi-page documents; one page leaves the room to the canvas.
  const multiPage=project.pages.length>1;useEffect(()=>{if(multiPage)setLeftOpen(true);},[multiPage]);
  const [demoHidden,setDemoHidden]=useState(()=>{try{return localStorage.getItem('bide-demo-notice')==='hidden';}catch{return false;}});
  const hideDemo=()=>{setDemoHidden(true);try{localStorage.setItem('bide-demo-notice','hidden');}catch{/* per-visit only */}};
  const [mobilePanel,setMobilePanel]=useState<'pages'|'properties'|null>(null);
  useDrawer(mobilePanel,()=>setMobilePanel(null),selected,sidePanel,historyLabels.current.past.length);
  const [draggingFile, setDraggingFile] = useState(false);
  const [pageMenu, setPageMenu] = useState<{id:string;x:number;y:number}|null>(null);
  const [pageDrag, setPageDrag] = useState<string | null>(null);
  const history = useRef<{ past: Project[]; future: Project[] }>({ past: [], future: [] });
  const clipboard = useRef<Obj | null>(null);
  const fileInput = useRef<HTMLInputElement>(null),tapHintShown=useRef(false);
  // The user's own font files (extra-fonts.ts): kept in this browser, offered in the font lists and tried when matching a scan.
  const fontInput=useRef<HTMLInputElement>(null),[yourFonts,setYourFonts]=useState<string[]>([]);
  useEffect(()=>{void restoreFonts().then(setYourFonts);},[]);
  async function addFonts(files:FileList|null){
    if(!files?.length)return;
    try{
      const added=await addFontFiles([...files],[...bundledFonts.map(f=>f.family),...systemFonts]);
      setYourFonts(extraFonts('yours').map(f=>f.family));
      if(canvasLoadError.current)setEpoch(v=>v+1);
      else if(canvas.current&&!loading.current){
        const refreshFont=(object:FabricObject)=>{if(object instanceof Textbox){object.initDimensions();object.setCoords();}if(object instanceof Group)object.getObjects().forEach(refreshFont);object.dirty=true;};
        canvas.current.getObjects().forEach(refreshFont);canvas.current.requestRenderAll();
      }
      rescanText(v=>v+1);
      notify(`${added.join(', ')} added. ${added.length===1?'It is':'They are'} in the font lists and tried when matching scanned text.`);
    }
    catch(e){notify(e instanceof Error?e.message:'That font could not be added.');}
    if(fontInput.current)fontInput.current.value='';
  }
  // The first screen says what Bide is for; dismissed for the session.
  // (Not shown to automated browsers unless ?welcome is in the address: tests drive the example page.)
  const [welcome,setWelcomeState]=useState(()=>{if(navigator.webdriver&&!new URLSearchParams(location.search).has('welcome'))return false;try{return sessionStorage.getItem('bide-welcome')!=='no';}catch{return true;}});
  const setWelcome=(v:boolean)=>{setWelcomeState(v);try{sessionStorage.setItem('bide-welcome',v?'yes':'no');}catch{}};
  const imageInput = useRef<HTMLInputElement>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const importMode = useRef<'open' | 'append'>('open');
  const saveCanvasRef = useRef<() => void>(() => {});
  // A toast with an action (Undo) stays a little longer; a new toast restarts the timer.
  const toastTimer = useRef(0), notify = (text: string, action?: {label:string;run:()=>void}) => { clearTimeout(toastTimer.current); setToast({text,action}); toastTimer.current = window.setTimeout(() => setToast(null), action ? 6000 : 4200); };
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  function commit(next: Project, reload = false, label?: string) {
    history.current.past.push(projectRef.current);historyLabels.current.past.push(label??historyLabel(projectRef.current,next));
    if (history.current.past.length > 45) {history.current.past.shift();historyLabels.current.past.shift();}
    history.current.future = [];historyLabels.current.future=[];
    projectRef.current = next; setProject(next); setSaved(false);
    if (reload) setEpoch(v => v + 1);
  }
  function capture(): Project {
    const c = canvas.current;
    if (!c || loading.current || canvasLoadError.current) return projectRef.current;
    const next = { ...projectRef.current, pages: projectRef.current.pages.map(p => p.id === pageIdRef.current ? { ...p, canvas: c.toObject(), thumb: c.toDataURL({ multiplier: thumbnailScale(c.getWidth(),c.getHeight()), format: 'png', enableRetinaScaling:false }) } : p) };
    return next;
  }
  function saveCanvas() {
    if (loading.current || !canvas.current) return;
    const next = capture();
    commit(next);
    setLayers([...canvas.current.getObjects()].reverse() as Obj[]);
    refresh(v => v + 1);
  }
  saveCanvasRef.current = saveCanvas;
  const finishPenRef=useRef(finishPen);finishPenRef.current=finishPen;
  function syncSelection() {
    const c = canvas.current;
    const active=(c?.getActiveObject() as Obj)||null;if(active){retouchTarget.current=active;if(regionRef.current?.readOnly)setRegion(null);}
    const editing=editingPath.current;if(editing&&active!==editing.path){editing.path.controls=editing.controls;editing.path.hasBorders=true;editing.path.setCoords();editingPath.current=null;}
    setSelected(active);
    if (c) setLayers([...c.getObjects()].reverse() as Obj[]);
    refresh(v => v + 1);
  }
  // `readable`: an opened scan, photo or PDF fills the width of the view (up
  // to 200%), its top first, so its text can be read and tapped; a whole A4
  // page fitted in a desktop window showed its text at 6 to 8 px.
  function fit(readable=false) {
    const root = workspace.current;
    const p = projectRef.current.pages.find(p => p.id === pageIdRef.current) || projectRef.current.pages[0];
    if (root && root.clientWidth>0 && root.clientHeight>0) {
      fittedPage.current=p.id;zoomAnchor.current = null;
      const whole=fitZoom(p.width, p.height, root.clientWidth, root.clientHeight, fitMargin(root));
      const wide=readable&&(p.source||p.file)?Math.min(2,(root.clientWidth-(fitMargin(root)?.x??80))/p.width):0;
      setZoom(Math.max(whole,wide)); root.scrollTo(0,0);
    }
  }
  function changeZoom(value: number, at?: {x:number;y:number}) {
    const root = workspace.current, board = artboard.current;
    if (root && board) {
      const viewport = root.getBoundingClientRect(), bounds = board.getBoundingClientRect();
      const screenX = at?.x ?? viewport.left + root.clientWidth/2;
      const screenY = at?.y ?? viewport.top + root.clientHeight/2;
      zoomAnchor.current = {x:(screenX-bounds.left)/zoomRef.current,y:(screenY-bounds.top)/zoomRef.current,screenX,screenY};
    }
    setZoom(clampZoom(value));
  }
  function selectWorkspace(next: Workspace) {
    setMenu(null);setModal(null);setPalette(false);setDraggingFile(false);setMobilePanel(null);
    if(next!=='documents'){documentView.current=next;if(next==='pdf')setPdfHome(true);}
    setView(next);
  }
  useWorkspaceTools(view, selectWorkspace);
  useLayoutEffect(()=>{if(ready&&view!=='documents'&&!(view==='pdf'&&pdfHome)&&fittedPage.current!==page.id)fit(true);},[view,pdfHome,ready]);

  useEffect(() => {
    const root=workspace.current;if(!root)return;
    const wheel=(event:WheelEvent)=>{
      if (!(event.ctrlKey||event.metaKey||event.altKey)) return;
      event.preventDefault();
      const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?root.clientHeight:1);
      changeZoom(zoomRef.current*Math.exp(-Math.max(-240,Math.min(240,delta))*0.003),{x:event.clientX,y:event.clientY});
    };
    root.addEventListener('wheel',wheel,{passive:false});
    return()=>root.removeEventListener('wheel',wheel);
  }, []);

  useEffect(() => {
    engineHealth().then(setHealth).catch(fail);
    restoreLocal().then(async data => {
      if (!openedByUser.current && data?.version === 1 && data.pages.length) {
        if(Object.keys(data.sources).length)await restoreSources(data.sources);
        if(openedByUser.current)return;
      projectRef.current = data; setProject(data); setPageId(data.pages[0].id); setEpoch(v => v + 1);
      }
    }).catch(fail).finally(() => setInitializing(false));
  }, []);

  useEffect(() => {
    if (initializing) return;
    const timer = setTimeout(() => autosave(project).then(() => setSaved(true)).catch(() => { setSaved(false); notify('Local autosave is unavailable. Save a .bide project to keep your work.'); }), 900);
    return () => clearTimeout(timer);
  }, [project, initializing]);

  useEffect(() => {
    const c = new Canvas(canvasEl.current!, { preserveObjectStacking: true, selection: true, backgroundColor: '', stopContextMenu: true });
    canvas.current = c;
    const detachEvents=attachCanvasEvents(c,{retouch,retouchSettings,retouchTarget,saveCanvasRef,syncSelection,notify,validateTextFont,toolRef,snapRef,projectRef,pageIdRef,zoomRef,penRef,finishPenRef,loading,openLayerMenu,setLayerMenu,zoomOutRef,finishPen,setPenPreview,pageRef,setCrop,cropRef,paintRef,colorRef,regionRef,selectionPixels,selectionLayer,selectModeRef,selectObjectRef,wandRef,showMask,outlineOf,setRegion,workspace,textFont,changeZoom,setTool});
    // Pinch to zoom and two-finger pan on touch screens.
    const detachTouch=workspace.current?attachTouchGestures(workspace.current,{canvas:()=>canvas.current,board:()=>artboard.current,zoom:()=>zoomRef.current,...detachEvents.touch,
      zoomAround:(value,at,screen)=>{const z=clampZoom(value),root=workspace.current,b=artboard.current?.getBoundingClientRect();if(!root||!b)return;
        if(Math.abs(z-zoomRef.current)<1e-4){root.scrollLeft+=b.left+at.x*z-screen.x;root.scrollTop+=b.top+at.y*z-screen.y;return;}
        zoomAnchor.current={x:at.x,y:at.y,screenX:screen.x,screenY:screen.y};setZoom(z);}}):undefined;
    setReady(true);
    return () => { retouch.current?.cancel();detachEvents();detachTouch?.(); void c.dispose(); canvas.current = null; };
  }, []);

  useEffect(() => {
    if (!ready || !canvas.current) return;
    const c = canvas.current; let cancelled = false; loading.current = true; canvasLoadError.current=null;
    retouch.current?.cancel();retouchTarget.current=null;setRegion(null);selectionTarget.current=null;
    const controller = new AbortController();
    c.discardActiveObject(); setSelected(null);
    canvasLoad.current=ensureDocumentFonts(page.canvas).then(()=>{if(cancelled)return;return c.loadFromJSON(page.canvas, undefined, { signal: controller.signal });}).then(() => {
      if (cancelled) return false;
      c.backgroundColor = page.source ? '' : page.color;
      c.getObjects().forEach(o => { if (!(o as Obj).id) Object.assign(o, { id: uid() }); });
      c.requestRenderAll(); loading.current = false; syncSelection();setTextScanRevision(v=>v+1);
      if(pendingLayerSelection.current){const object=c.getObjects().find(o=>(o as Obj).id===pendingLayerSelection.current);pendingLayerSelection.current=null;if(object){c.setActiveObject(object);selectionTarget.current=(object as Obj).id!;syncSelection();}}
      if(pendingTextEdit.current){const object=c.getObjects().find(o=>(o as Obj).id===pendingTextEdit.current);pendingTextEdit.current=null;if(object instanceof Textbox){c.setActiveObject(object);object.enterEditing();object.selectAll();syncSelection();}}
      if (fittedPage.current !== page.id) fit(true);
      // Generate a real thumbnail without treating it as a user edit.
      const thumb = c.toDataURL({ multiplier: thumbnailScale(c.getWidth(),c.getHeight()), format: 'png', enableRetinaScaling:false });
      setProject(current => {
        const next = { ...current, pages: current.pages.map(p => p.id === page.id ? { ...p, thumb } : p) };
        projectRef.current = next;
        return next;
      });
      return true;
    }).catch(e => { if (!cancelled) { canvasLoadError.current=e instanceof Error?e:new Error(String(e));c.clear();setLayers([]);setSelected(null);loading.current = false; fail(e); } return false; });
    return () => { cancelled = true; controller.abort(); };
  }, [ready, pageId, epoch]);

  useEffect(()=>{
    if(!ready||initializing||loading.current||aiReady===undefined)return;
    const settings=[ocr.grouping,ocr.thorough,ocr.languages.join('+'),ocr.engine,ocr.aiSharpen,ocr.script,ocr.accurate,aiReady].join('|'),same=scanSettings.current===settings;scanSettings.current=settings;
    const kept=same?keptRegions.current.get(page.canvas):undefined;
    // An edit can land while the font is still matched: that step stops, and its progress text with it.
    if(kept){setTextRegions(kept);setTextScanStatus(s=>s.includes('…')?ocrScanStatus(kept.length,ocr.engine==='paddle'&&aiReady?'AI OCR':'OCR',false,kept.filter(isUncertain).length):s);return;}
    const scanController=new AbortController(),signal=scanController.signal;setTextRegions([]);const p=page,c=canvas.current!;
    // The bar stays up while rescanning, so its settings menu does not close mid-change.
    if(!hasScannableContent(p,c)){setTextScanStatus('');return;}setTextScanStatus(s=>s?'Looking for text…':s);
    const scan=async()=>{try{const {regions,all,status,suggestedFont}=await scanPageText(p,c,{signal,grouping:ocr.grouping,thorough:ocr.thorough,languages:ocr.languages,engine:aiReady?ocr.engine:'tesseract',aiSharpen:aiReady&&ocr.aiSharpen,script:ocr.script,accurate:ocr.accurate,onStatus:s=>{if(!signal.aborted)setTextScanStatus(s);},onRegions:r=>{if(!signal.aborted)setTextRegions(r);}});if(signal.aborted)return;if(all?.length&&!pageOcrRegions.current.has(p.id))pageOcrRegions.current.set(p.id,all);setTextRegions(regions);if(regions.length&&matchMedia('(pointer:coarse)').matches&&!tapHintShown.current){tapHintShown.current=true;notify('Tap a line of text to change it.');}setTextScanStatus(status);if(suggestedFont&&!ocrFontChosen.current)setOcr(o=>({...o,font:suggestedFont}));}
      catch(e){if(!signal.aborted)setTextScanStatus('Text detection unavailable: '+(e instanceof Error?e.message:String(e)));}};
    const scanTimer=setTimeout(()=>void scan(),120);return()=>{clearTimeout(scanTimer);scanController.abort();};
  },[ready,initializing,page.id,page.source,textScanRevision,ocr.grouping,ocr.thorough,ocr.languages.join('+'),ocr.engine,ocr.aiSharpen,ocr.script,ocr.accurate,aiReady]);
  // The current PDF page's own form fields.
  // The list is kept until the new one arrives, so filling a field does not flicker the panel.
  useEffect(()=>{let live=true;if(!page.source){setPdfFields([]);return;}void pdfFormFields(page.source,page.index).then(f=>{if(live)setPdfFields(f);},()=>{if(live)setPdfFields([]);});return()=>{live=false;};},[page.source,page.index]);
  // A turned or tilted photo of a page is offered a one-click straighten (image
  // pages only; shown once OCR finds text, so ordinary photos get no hint).
  useEffect(()=>{
    setTilt(null);if(!ready||initializing||loading.current||aiReady===undefined||page.source)return;const p=page,c=canvas.current!;
    if(!hasScannableContent(p,c))return;const controller=new AbortController();
    const timer=setTimeout(()=>void pageComposite(c,p).then(raster=>detectTilt(raster,{ai:!!aiReady,signal:controller.signal})).then(t=>{if(t&&!controller.signal.aborted)setTilt({pageId:p.id,tilt:t});},()=>{}),300);
    return()=>{clearTimeout(timer);controller.abort();};
  },[ready,initializing,page.id,page.source,textScanRevision,aiReady]);
  async function unlockOriginalPdf(){
    const original=projectRef.current.pages.find(p=>p.id===pageIdRef.current);if(!original?.source||busy||loading.current)return;
    setBusy('Unlocking PDF as an image layer…');
    try{
      const url=await pagePreview(original.source,original.index,300/72);
      const blob=await (await fetch(url)).blob();
      const data=await readDataUrl(blob);
      const image=await FabricImage.fromURL(data);image.set({left:0,top:0,scaleX:original.width/image.width,scaleY:original.height/image.height,lockMovementX:false,lockMovementY:false,lockScalingX:false,lockScalingY:false,lockRotation:false});
      Object.assign(image,{id:uid(),name:'Original PDF · editable image'});
      if(pageIdRef.current!==original.id)return;const current=capture(),latest=current.pages.find(p=>p.id===original.id);if(latest?.source!==original.source)return;
      pendingLayerSelection.current=(image as Obj).id!;setTool('select');commit({...current,pages:current.pages.map(p=>p.id===original.id?unlockPdfPage(p,image.toObject()):p)},true);
      notify('PDF unlocked as an image. Use Marquee or Lasso; Undo restores the original PDF.');
    }catch(e){fail(e);}finally{setBusy('');}
  }
  async function validateTextFont(o:Obj){
    if(!(o instanceof Textbox))return;const data=(o as Obj).pdfFontData,text=o.text,family=o.fontFamily,weight=o.fontWeight,style=o.fontStyle,styles=JSON.stringify(o.styles);
    let reason:string|undefined;
    try{reason=data&&family.startsWith('PDFfont-')&&!await fontSupportsText(data,text)?'The embedded PDF font does not contain some typed characters. Your text and font were kept. Remove those characters or choose Font family explicitly before downloading.':await bundledPdfFontError(o);}catch(error){reason=error instanceof Error?error.message:'The selected font could not be checked. Your text and font were kept.';}
    if(!reason)return;
    const contains=(objects:FabricObject[]):boolean=>objects.some(object=>object===o||object instanceof Group&&contains(object.getObjects()));
    if(!canvas.current||!contains(canvas.current.getObjects())||o.text!==text||o.fontFamily!==family||o.fontWeight!==weight||o.fontStyle!==style||(o as Obj).pdfFontData!==data||JSON.stringify(o.styles)!==styles)return;
    fail(new Error(reason));
  }
  // Native PDF edits first use their original text operators. A text layer is
  // an explicit alternative; substituting its font still needs New font mode.
  async function editDetectedText(region:TextRegion,asTextbox?:{text?:string;note?:string;allowNewFont?:boolean}){
    if(busy||loading.current)return;if(region.kind==='pdf'&&!asTextbox){openTextEdit(region);return;}const originalPage=page;setBusy('Making text editable…');
    try{if(region.kind==='ocr'&&ocr.background==='transparent'&&originalPage.source)throw new Error('Unlock Original PDF first to clear scanned text to transparency.');
      const exactFontError='The exact PDF font is unavailable for this text. Original PDF font mode keeps this page unchanged. Choose New font text box explicitly to allow a metric-compatible replacement.';
      const shown=asTextbox?.text===undefined?region:{...region,text:asTextbox.text};
      const native=region.kind==='pdf',allowNewFont=ocr.editMode==='font'||!!asTextbox?.allowNewFont,canDraw=native&&region.fontData&&region.fontId?await fontSupportsText(region.fontData,shown.text):false;
      if(native&&!canDraw&&!allowNewFont)throw new Error(exactFontError);
      const editableRegion=native&&!canDraw?{...shown,fontData:undefined,fontId:undefined}:shown;
      const {text,embedded}=await matchedDetectedTextbox(editableRegion,canvas.current!,originalPage,pageOcrRegions.current.get(originalPage.id)??textRegions,{ocrFont:ocr.font,ocrStyle:ocr.style,matchBlur:ocr.matchBlur,autoFont:!ocrFontChosen.current,appearanceRegions:textRegions});
      if(native&&!embedded&&!allowNewFont)throw new Error(exactFontError);
      if(native){const refusal=await bundledPdfFontError(text,true);if(refusal){refuse(refusal);return;}}
      let nextSource=originalPage.source,nextData:string|undefined;
      if(region.kind==='pdf'&&originalPage.source){const result=await removePdfText(originalPage.source,originalPage.index,region.id);nextSource=result.id;nextData=result.data;}
      if(pageIdRef.current!==originalPage.id)return;const current=capture();const objects=[...((current.pages.find(p=>p.id===originalPage.id)!.canvas.objects||[]) as unknown[])].filter(o=>!region.layer||(o as {id?:string}).id!==region.layer);
      if(region.kind==='ocr')await coverOcrText(canvas.current!,originalPage,[region],objects,{mode:ocr.background,color:ocr.color,padding:ocr.padding,others:textRegions,onProgress:f=>setBusy(`AI filling background… ${Math.round(f*100)}%`)});
      if(pageIdRef.current!==originalPage.id)return;
      objects.push(text.toObject());pendingTextEdit.current=text.id;setTool('select');const before=projectRef.current;setTextRegions([]);commit({...current,sources:nextData&&nextSource?{...current.sources,[nextSource]:nextData}:current.sources,pages:current.pages.map(p=>p.id===originalPage.id?{...p,source:nextSource,color:region.kind==='ocr'&&ocr.background==='transparent'?'transparent':p.color,canvas:{...p.canvas,objects},thumb:undefined}:p)},true);
      if(native)setTextEdit(null);
      // OCR fields stay as they are (a PDF's own text is read again, quickly, from its new source).
      if(region.kind==='ocr'){const rest=textRegions.filter(r=>r.id!==region.id);keepRegions(before,originalPage.id,textRegions);keepRegions(projectRef.current,originalPage.id,rest);setTextRegions(rest);}
      notify(asTextbox?.note??(region.kind==='ocr'?(ocr.background==='transparent'?'Old image text cleared to transparency. Undo restores the cleared area.':'OCR text is editable. Check recognition, font and background patch.'):embedded?'Editing with the embedded PDF font.':'Text is editable using a matching bundled font.'));
    }catch(e){fail(e);}finally{setBusy('');}
  }
  // A digital PDF's line is written again in its own font, in place (pdf-inplace.ts);
  // Unsafe rewrites preserve the document and input; only an explicit New font
  // choice permits the existing replacement-text path.
  async function editPdfText(region:TextRegion,text:string){
    const originalPage=page;if(busy||loading.current||!originalPage.source)return;setBusy('Writing the new text into the PDF…');let why='';
    try{const result=await replacePdfText(originalPage.source,originalPage.index,region.id,text);
      if('fallback' in result)why=result.fallback;
      else if(pageIdRef.current===originalPage.id){const current=capture();setTextEdit(null);setTextRegions([]);
        commit({...current,sources:{...current.sources,[result.id]:result.data},pages:current.pages.map(p=>p.id===originalPage.id?{...p,source:result.id,thumb:undefined}:p)},true);
        notify("Edited in the PDF's own font. Undo restores the original.");}
    }catch(e){fail(e);}finally{setBusy('');}
    if(why&&pageIdRef.current===originalPage.id){
      // The PDF keeps only the letters it used ("no “7”"): when the app has
      // the font's own family, the line is set again in it, which looks the same.
      const own=/font has no/.test(why)?sameFamily(region.fontName,bundledFonts.map(f=>f.family)):undefined;
      if(own){refusalSeen.current='';await editDetectedText(region,{text,allowNewFont:true,note:`The PDF held only some letters of ${own}; the line is set again in Bide's full ${own}. Undo restores the original.`});return;}
      if(ocr.editMode==='font')await editDetectedText(region,{text,note:`${why} New font was explicitly selected; the line is now an editable text box.`});
      // Said in the still-open dialog, beside its New font text box choice.
      else refuse(why);
    }
  }

  // Replace OCR regions in one undo step (see ocr-replace.ts).
  async function replaceOcrRegions(items:OcrEdit[],{letters,done,refused,redraw,ai}:{letters:boolean;done:(lettersUsed:number,fontUsed:number,borrowed:number,drawn?:string[],face?:string,aiDrawn?:string[])=>string;refused?:(reason:string)=>void;redraw?:{face:LetterFace;ink:number};ai?:AiLetters}){
    // A field edited before starts again from its original letters, and its earlier edit layer goes.
    const regions=items.filter(i=>i.region.kind==='ocr').map(({region,text})=>({region:region.original??region,text:text??(region.original?region.text:undefined)}));if(busy||loading.current||!regions.length)return false;const originalPage=page,c=canvas.current!;setBusy(`Replacing ${regions.length} text region${regions.length===1?'':'s'}…`);
    const replaced=new Set(items.map(i=>i.region.layer).filter(Boolean)),earlier=c.getObjects().filter(o=>replaced.has((o as Obj).id)).map(o=>({o,at:c.getObjects().indexOf(o)}));
    earlier.forEach(({o})=>c.remove(o));
    try{
      const plan=await planOcrReplacement(c,originalPage,regions,{settings:ocr,pageRegions:pageOcrRegions.current.get(originalPage.id)??textRegions,others:textRegions,letters,autoFont:!ocrFontChosen.current,redraw,ai});
      if(pageIdRef.current!==originalPage.id)return false;const current=capture();const objects=[...((current.pages.find(p=>p.id===originalPage.id)!.canvas.objects||[]) as unknown[])];
      await plan.apply(objects,f=>setBusy(`AI filling background… ${Math.round(f*100)}%`));
      if(pageIdRef.current!==originalPage.id)return false;
      setTool('select');const before=projectRef.current,shown=regionsAfterEdit(textRegions,plan.edits);earlier.length=0;
      commit({...current,pages:current.pages.map(p=>p.id===originalPage.id?{...p,color:plan.transparent?'transparent':p.color,canvas:{...p.canvas,objects},thumb:undefined}:p)},true);
      // The other fields stay tappable: no rescan after the reload.
      keepRegions(before,originalPage.id,textRegions);keepRegions(projectRef.current,originalPage.id,shown);setTextRegions(shown);
      notify(done(plan.letters,plan.fonts,plan.borrowed,plan.drawn,plan.face,plan.aiDrawn));return true;
    }catch(e){if(refused&&e instanceof LetteringError)refused(e.reason);else fail(e);return false;}finally{if(earlier.length&&pageIdRef.current===originalPage.id){earlier.forEach(({o,at})=>c.insertAt(at,o));c.requestRenderAll();}setBusy('');}
  }
  // The letters drawn in a font for an edit (those the page could not lend),
  // drawn again softer, crisper, stronger or paler as the user sets them.
  const redrawLetters=async(layer:Obj,change:{softness?:number;ink?:number})=>{
    const region=textRegions.find(r=>r.layer===layer.id),face=(layer as Obj&{drawnFace?:LetterFace}).drawnFace;if(!region||!face)return;
    const ink=change.ink??(layer as Obj&{drawnInk?:number}).drawnInk??1,id=await new Promise<string|undefined>(resolve=>{let made:string|undefined;void replaceOcrRegions([{region,text:region.text}],{letters:false,redraw:{face:{...face,softness:change.softness??face.softness},ink},done:()=>{made='done';return 'Drawn letters updated. Undo restores the previous look.';}}).then(()=>resolve(made));});
    // Keep the edit selected, so the sliders stay in reach.
    if(id){const text=(layer as Obj&{editedText?:string}).editedText,found=()=>canvas.current?.getObjects().find(o=>o!==layer&&(o as Obj&{drawnFace?:unknown}).drawnFace&&(o as Obj&{editedText?:string}).editedText===text&&Math.abs(o.left-layer.left)<2&&Math.abs(o.top-layer.top)<2);
      // (The page is loaded again after the edit: the new layer appears a moment later.)
      for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,100));try{await canvasLoad.current;}catch{}const again=found();if(again&&canvas.current!.getActiveObject()!==again){canvas.current!.setActiveObject(again);canvas.current!.requestRenderAll();}if(again&&i>4)break;}}
  };
  const convertAllDetectedText=async()=>{if(ocr.editMode!=='font'){fail(new Error('Convert all creates new font text. Choose New font explicitly in OCR settings first.'));return;}await replaceOcrRegions(textRegions.filter(r=>r.kind==='ocr').map(region=>({region})),{letters:false,done:(_,n)=>`${n} text regions are now crisp editable text. Undo restores the original.`});};
  const editRegionText=async(region:TextRegion,text:string)=>{if(region.kind==='pdf'){await editPdfText(region,text);return;}setTextEditRefusal('');if(await replaceOcrRegions([{region,text}],{letters:true,done:lettersNote,refused:refuse}))setTextEdit(null);};
  // Missing letters redrawn by AI after a refusal: on the server the user set
  // (they agreed to upload this line; the button names it), else on this computer.
  const editRegionWithAi=async(region:TextRegion,text:string)=>{
    const server=aiLettersServer(),where=server?` (${serverHost(server)})`:' on this computer';setTextEditRefusal('');
    let failed='';
    const drawer:Drawer=server?serverDrawer(server):async(style,styleText,asked,signal)=>(await import('./browser/emuru')).drawHere(style,styleText,asked,{signal,onProgress:p=>setBusy(p.loaded<p.total?`Loading the AI letters model… ${Math.round(100*p.loaded/p.total)}%`:`Redrawing “${asked}” with AI letters${where}…`)});
    const ai:AiLetters=async(style,lacking,wanted)=>{const asked=wordsToDraw(wanted,lacking);if(!asked){failed='the words to redraw are too long for the AI letters model (24 characters at most).';return undefined;}
      setBusy(`Redrawing “${asked}” with AI letters${where}…`);
      try{const made=await aiDrawnWord(drawer,style,region.original??region,asked);
       if(made&&'read' in made){failed=made.read?`the AI letters model was asked for “${asked}”, but its drawing reads “${made.read}”.`:`the AI letters model did not draw “${asked}” legibly in this lettering.`;return undefined;}
       failed=made?`the AI letters model drew “${asked}”, but its letters could not be fitted into this line.`:`the AI letters model drew nothing for “${asked}” in this lettering.`;return made;}
      catch(e){failed=`${server?'the AI letters server could not be reached':'the AI letters model could not run'} (${e instanceof Error?e.message:String(e)}).`;return undefined;}};
    const note=(aiDrawn:string[]|undefined,otherwise:string)=>aiDrawn?.length?`The line keeps its own letters; ${[...new Set(aiDrawn)].map(ch=>`“${ch}”`).join(', ')} ${new Set(aiDrawn).size>1?'were':'was'} redrawn in its lettering by AI letters${where}. Undo restores the original.`:otherwise;
    if(region.kind==='pdf'){await redrawPdfLine(region,text,ai,()=>failed,note);return;}
    if(await replaceOcrRegions([{region,text}],{letters:true,ai,done:(l,f,b,_d,_face,aiDrawn)=>note(aiDrawn,lettersNote(l,f,b)),refused:why=>refuse(failed||why)}))setTextEdit(null);
  };
  // A digital PDF's line whose font lacks a letter: its stored text is taken off
  // and the line put back as a picture, its own letters with the missing ones
  // redrawn. The new text is stored invisibly on export, for search and copy.
  async function redrawPdfLine(region:TextRegion,text:string,ai:AiLetters,failed:()=>string,note:(aiDrawn:string[]|undefined,otherwise:string)=>string){
    const originalPage=page,c=canvas.current;if(busy||loading.current||!c||!originalPage.source)return;setBusy('Reading this line’s letters…');
    try{
      const [line,...others]=await pdfLineCells(originalPage,region,textRegions);if(!line){refuse('the letters of this line cannot be told apart.');return;}
      const plan=await planOcrReplacement(c,originalPage,[{region:line,text}],{settings:ocr,pageRegions:[line,...others],others:[line,...others],letters:true,autoFont:!ocrFontChosen.current,ai}),made:unknown[]=[];await plan.apply(made);
      const picture=await pdfLinePicture(originalPage,line,made[0] as Parameters<typeof pdfLinePicture>[2]),result=await removePdfText(originalPage.source,originalPage.index,region.id);
      if(pageIdRef.current!==originalPage.id)return;
      const current=capture(),objects=[...((current.pages.find(p=>p.id===originalPage.id)!.canvas.objects||[]) as unknown[]),picture.toObject()];setTextEdit(null);setTextRegions([]);
      commit({...current,sources:{...current.sources,[result.id]:result.data},pages:current.pages.map(p=>p.id===originalPage.id?{...p,source:result.id,canvas:{...p.canvas,objects},thumb:undefined}:p)},true);
      notify(note(plan.aiDrawn,'The line keeps its own letters, now as a picture. Undo restores the original.'));
    }catch(e){if(e instanceof LetteringError)refuse(failed()||e.reason);else fail(e);}finally{setBusy('');}
  }
  // After a refusal, the user may set this one line in the OCR font instead.
  const editRegionInFont=async(region:TextRegion,text:string)=>{if(await replaceOcrRegions([{region,text}],{letters:false,done:(_l,fonts,_b,drawn,face)=>!fonts&&drawn?.length?`The line keeps its own letters; only ${[...new Set(drawn)].map(ch=>`“${ch}”`).join(', ')} ${new Set(drawn).size>1?'are':'is'} drawn in the matched font. Select the edit to adjust their softness and ink. Undo restores the original.`:!fonts?lettersNote(1,0):`This line is now text in ${face?`${face}${extraFonts('web').some(f=>f.family===face)?' (an open font fetched for this page)':''}`:'the matched font'}, as you chose. Undo restores the original.`}))setTextEdit(null);};
  const findAndReplace=async(find:string,replacement:string,matchCase:boolean)=>{const matches=findMatches(textRegions,find,matchCase);if(await replaceOcrRegions(matches.map(region=>({region,text:replaceText(region.text,find,replacement,matchCase)})),{letters:ocr.editMode==='letters',done:(l,f,b)=>`Replaced in ${l+f} line${l+f===1?'':'s'}. `+(ocr.editMode==='letters'?lettersNote(l,f,b):'Undo restores the original.')}))setFindOpen(false);};

  function closeSelectedText(){
    selectedTextJob.current?.controller.abort();selectedTextJob.current=null;setModal(m=>m==='readtext'?null:m);
  }
  // A cancelled read or a different page cannot publish a late result.
  useEffect(()=>{closeSelectedText();},[pageId,epoch]);
  useEffect(()=>{const job=selectedTextJob.current;if(job&&!sameReadablePage(page,job.page)){job.controller.abort();selectedTextJob.current=null;setSelectedTextRead({pending:false,status:'',text:'',error:'The page changed. Read this area again.'});}},[page.canvas,page.source,page.index,page.width,page.height,page.color,page.forms]);
  useEffect(()=>()=>{selectedTextJob.current?.controller.abort();selectedTextJob.current=null;},[]);
  async function readSelectionText(){
    const c=canvas.current,r=region,p=page;if(busy||loading.current)return;
    if(!c||view==='documents'||view==='pdf'&&pdfHome){selectWorkspace('photo');setTool('marquee');notify('Draw an area around the text, then choose Read text.');return;}
    if(!r){setTool('marquee');notify('Draw an area around the text, then choose Read text.');return;}if(aiReady===undefined)return;
    selectedTextJob.current?.controller.abort();const job={controller:new AbortController(),page:p,target:c};selectedTextJob.current=job;
    setSelectedTextRead({pending:true,status:'Reading text…',text:'',error:''});setModal('readtext');
    const current=()=>selectedTextJob.current===job&&!job.controller.signal.aborted&&pageIdRef.current===p.id&&canvas.current===c&&sameReadablePage(projectRef.current.pages.find(p=>p.id===job.page.id),job.page);
    try{
      const text=await readSelectedText(c,p,{points:r.points.map(point=>({...point})),mask:r.mask},{signal:job.controller.signal,engine:aiReady?ocr.engine:'tesseract',languages:ocr.languages,script:ocr.script,accurate:ocr.accurate,thorough:ocr.thorough,grouping:ocr.grouping,onProgress:(fraction,label)=>{if(current())setSelectedTextRead(value=>({...value,status:`${label}… ${Math.round(fraction*100)}%`}));}});
      if(current())setSelectedTextRead({pending:false,status:'',text,error:''});
    }catch(error){if(current())setSelectedTextRead({pending:false,status:'',text:'',error:error instanceof Error?error.message:'This area could not be read. Try again.'});}
  }

  // Selection helpers -----------------------------------------------------
  const outlineOf=(points:SelectionPoint[])=>points.length>2?'M'+points.map(p=>`${p.x} ${p.y}`).join('L')+'Z':'';
  const selectionPixels=(r:NonNullable<typeof region>)=>{if(r.readOnly)throw new Error('This PDF area only reads text. Unlock the PDF to edit its pixels.');return r.mask??polygonMask(r.points,pageRef.current);};
  // The layer a selection applies to: the one chosen before, else the top unlocked image.
  function selectionLayer(){
    const c=canvas.current;if(!c)return undefined;
    const target=(c.getObjects().find(o=>(o as Obj).id===selectionTarget.current)||[...c.getObjects()].reverse().find(o=>o instanceof FabricImage&&o.visible&&!o.lockMovementX)) as Obj|undefined;
    if(target)selectionTarget.current=target.id||null;
    return target&&!target.lockMovementX?target:undefined;
  }
  function showMask(id:string,mask:Mask){
    if(!maskBounds(mask,128)){setRegion(null);notify('Nothing was selected. Try a higher tolerance or another spot.');return;}
    setRegion({id,points:[],mask,outline:maskOutline(mask)});
  }
  const selectionCutout=(object:FabricObject)=>{const p=pageRef.current;return maskedCutout(pageRaster(canvas.current!,p.width,p.height,[object]),selectionPixels(region!),p);};
  async function selectSubject(){
    const c=canvas.current,target=selectionLayer();if(!c||busy)return;
    if(!target){notify(page.source?'Unlock Original PDF in Layers first, so the selection has pixels to act on.':'Add or select an image layer first.');return;}
    setBusy('Finding the subject with AI…');
    try{const raster=await pageComposite(c,page),{segmentSubject}=await import('./browser/ai-tools'),map=await segmentSubject(raster);
      showMask(target.id!,scaledMask(map.values,map.width,map.height,page));setTool(t=>['marquee','lasso','wand','object'].includes(t)?t:'marquee');notify('Subject selected. Refine it, or use Keep inside to mask the layer.');}
    catch(e){fail(e);}finally{setBusy('');}
  }
  // Object select: SlimSAM picks the object under the click. The page is
  // encoded once per version of its layers (a few seconds), then every click
  // is decoded in a fraction of a second. Shift adds, Alt subtracts.
  const objectEmbedding=useRef<{canvas:unknown;embedding:Promise<import('./browser/ai-tools').ObjectEmbedding>}|null>(null);
  function prepareObjects(){
    const c=canvas.current!,p=pageRef.current;
    if(objectEmbedding.current?.canvas!==p.canvas){
      const embedding=Promise.all([import('./browser/ai-tools'),pageComposite(c,p)]).then(([m,raster])=>m.embedForObjects(raster));
      objectEmbedding.current={canvas:p.canvas,embedding};embedding.catch(()=>{if(objectEmbedding.current?.embedding===embedding)objectEmbedding.current=null;});
    }
    return objectEmbedding.current.embedding;
  }
  // Encoding starts when the tool is picked, so the first click is quicker.
  useEffect(()=>{if(tool==='object'&&aiReady&&canvas.current&&!loading.current)void prepareObjects().catch(()=>{});},[tool,aiReady,page.canvas]);
  async function selectObjectAt(id:string,pt:{x:number;y:number},op:MaskOp,base:typeof region){
    const c=canvas.current,p=pageRef.current;if(!c||busy)return;
    if(!aiReady){notify('Object select needs the bundled AI models (full download).');return;}
    try{
      const {objectMask}=await import('./browser/ai-tools');
      if(objectEmbedding.current?.canvas!==p.canvas)setBusy('Preparing object selection with AI…');
      const embedding=await prepareObjects(),k=embedding.width/p.width;setBusy('Selecting the object…');
      const map=await objectMask(embedding,[{x:pt.x*k,y:pt.y*k,positive:true}]);
      showMask(id,combineMasks(base?selectionPixels(base):null,scaledMask(map.values,map.width,map.height,p),op));
    }catch(e){fail(e);}finally{setBusy('');}
  }
  // The canvas handlers are registered once; they call the current version.
  const selectObjectRef=useRef(selectObjectAt);selectObjectRef.current=selectObjectAt;
  // AI background removal as a layer mask (non-destructive: paint or delete the mask).
  async function removeBackground(){
    const c=canvas.current,o=c?.getActiveObject() as Obj|undefined;if(!c||!o||busy)return;
    if(!(o instanceof FabricImage)||o.lockMovementX){notify('Select an unlocked image layer first.');return;}
    setBusy('Removing the background with AI…');
    try{const b=o.getBoundingRect(),x=Math.max(0,Math.floor(b.left)),y=Math.max(0,Math.floor(b.top)),w=Math.min(Math.ceil(page.width),Math.ceil(b.left+b.width))-x,h=Math.min(Math.ceil(page.height),Math.ceil(b.top+b.height))-y;
      if(w<4||h<4)throw new Error('The image is outside the page.');
      const raster=pageRaster(c,page.width,page.height,[o]),crop=Object.assign(document.createElement('canvas'),{width:w,height:h});crop.getContext('2d')!.drawImage(raster,x*raster.width/Math.ceil(page.width),y*raster.height/Math.ceil(page.height),w*raster.width/Math.ceil(page.width),h*raster.height/Math.ceil(page.height),0,0,w,h);
      const {segmentSubject}=await import('./browser/ai-tools'),map=await segmentSubject(crop);
      o.set({clipPath:layerMaskFromPage(o,scaledMask(map.values,map.width,map.height,page,{left:x,top:y,width:w,height:h}))});c.requestRenderAll();saveCanvas();syncSelection();
      notify('Background removed with a layer mask. Paint the mask to refine it; Undo restores the image.');}
    catch(e){fail(e);}finally{setBusy('');}
  }
  function openColorRange(){
    const c=canvas.current,target=selectionLayer();if(!c)return;
    if(!target){notify('Select an unlocked layer first.');return;}
    try{setColorRange({sample:samplePage(c,page,wand.allLayers?undefined:[target]),id:target.id!,before:region});}catch(e){fail(e);}
  }
  function previewColorRange(color:string,fuzziness:number){
    if(!colorRange)return 0;const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)),{sample}=colorRange;
    const m=colorRangeMask(sample.data,sample.width,sample.height,rgb,fuzziness),area=Math.round(maskArea(m));
    if(area)setRegion({id:colorRange.id,points:[],mask:m,outline:maskOutline(m)});else setRegion(colorRange.before);
    return area;
  }
  function runSelection(action:SelectionAction,amount=4){
    const r=region,id=r?.id;
    if(action==='read-text'){void readSelectionText();return;}
    if(r?.readOnly&&!['unlock','all','deselect'].includes(action)){notify('This PDF area only reads text. Choose Read text or unlock the PDF to edit pixels.');return;}
    switch(action){
      case 'unlock':setRegion(null);void unlockOriginalPdf();return;
      case 'copy':copyToClipboard();return;
      case 'paste':void pasteFromClipboard();return;
      case 'keep':case 'hide':void applySelection(action);return;
      case 'layer':void applySelection('copy');return;
      case 'mask':void applySelection('keep');return;
      case 'ai-remove':void aiRemove();return;
      case 'redact':{const b=r&&maskBounds(selectionPixels(r),1);if(b){setRegion(null);void redactAreas([b]);}return;}
      case 'subject':void selectSubject();return;
      case 'color-range':openColorRange();return;
      case 'deselect':setRegion(null);setTool('select');return;
      case 'all':{const target=selectionLayer();if(!target){if(page.source){setRegion({id:`pdf:${page.id}`,points:rectanglePoints({x:0,y:0},{x:page.width,y:page.height}),readOnly:true});return;}notify('Select an unlocked layer first.');return;}const {width,height}=maskSize(page);showMask(target.id!,createMask(width,height,255));return;}
    }
    if(!r||!id)return;
    const pixels=selectionPixels(r);
    const next=action==='inverse'?invertMask(pixels):action==='feather'?featherMask(pixels,amount):action==='expand'?growMask(pixels,amount):action==='contract'?growMask(pixels,-amount):smoothMask(pixels,amount);
    showMask(id,next);
  }

  // LaMa fills the selected area from its surroundings, as a separate undoable layer.
  async function aiRemove(){
    const c=canvas.current;if(!c||!region||busy)return;if(region.readOnly){notify('This PDF area only reads text. Unlock the PDF to edit pixels.');return;}const pixels=selectionPixels(region);setBusy('Removing with AI…');
    try{const patches=await aiRemoveSelection(c,page,pixels,f=>setBusy(`Removing with AI… ${Math.round(f*100)}%`));for(const patch of patches)c.add(patch);setRegion(null);setTool('select');c.requestRenderAll();saveCanvas();notify('Selection filled with AI as a new layer. Undo or delete the layer to restore it.');}
    catch(e){fail(e);}finally{setBusy('');}
  }
  // Turn and rotate every layer so the page's text is upright and level. A
  // quarter turn swaps the page's width and height; guides are dropped then.
  async function straightenPage(known?:Tilt){
    if(busy||loading.current||!designOnly())return;const c=canvas.current;if(!c)return;
    let t=known;
    if(!t){setBusy('Measuring the page tilt…');try{t=await detectTilt(await pageComposite(c,page),{ai:!!aiReady});}catch(e){fail(e);return;}finally{setBusy('');}}
    if(!t){notify('The page already looks straight.');return;}
    if(t.sheet){flattenSheet(t.sheet);return;}
    const angle=-(t.turn+t.skew),swap=t.turn%180!==0,width=swap?page.height:page.width,height=swap?page.width:page.height;
    const from=new Point(page.width/2,page.height/2),shift=new Point(width/2,height/2).subtract(from),rad=util.degreesToRadians(angle);
    pageGeometry(t.turn?'Rotate page upright':'Straighten page',width,height,o=>{
      const center=o.getCenterPoint().rotate(rad,from).add(shift);o.rotate(((o.angle+angle)%360+360)%360);o.setPositionByOrigin(center,'center','center');
    },g=>t.turn?{x:[],y:[]}:g);
    setTilt(null);setTextScanRevision(r=>r+1);notify(`Page ${t.turn?`rotated ${t.turn===180?'upright':t.turn===90?'left':'right'}`:''}${t.turn&&t.skew?' and ':''}${t.skew?`straightened ${Math.abs(t.skew).toFixed(1)}°`:''}. Undo restores it.`);
  }
  // A sheet photographed at an angle: the page's main image is replaced by
  // the sheet pulled out to a rectangle, and the page takes the sheet's size.
  function mainImage(c:Canvas){
    const images=c.getObjects().filter((o):o is FabricImage=>o instanceof FabricImage&&o.visible);
    return images.sort((a,b)=>b.getScaledWidth()*b.getScaledHeight()-a.getScaledWidth()*a.getScaledHeight())[0] as (FabricImage&Obj)|undefined;
  }
  function flattenSheet(sheet:{x:number;y:number}[]){
    const c=canvas.current;if(!c)return;const image=mainImage(c);
    if(!image){notify('Open a photo of a page first.');return;}if(image.lockMovementX){notify('Unlock the image layer first.');return;}
    try{
      const raster=pageRaster(c,page.width,page.height,[image]),corners=sheet.map(p=>({x:p.x*raster.width,y:p.y*raster.height}));
      let {width,height}=sheetSize(corners);const k=Math.min(1,4000/Math.max(width,height));width=Math.max(1,Math.round(width*k));height=Math.max(1,Math.round(height*k));
      const flat=Object.assign(document.createElement('canvas'),{width,height});
      flat.getContext('2d')!.putImageData(new ImageData(unwarpPixels(raster.getContext('2d')!.getImageData(0,0,raster.width,raster.height),corners,width,height),width,height),0,0);
      const index=c.getObjects().indexOf(image),next=Object.assign(new FabricImage(flat,{left:0,top:0}),{id:image.id,name:image.name});
      c.remove(image);c.insertAt(index,next);
      pageGeometry('Flatten page',width,height,()=>{},()=>({x:[],y:[]}));
      setTilt(null);setTextScanRevision(r=>r+1);notify('Page flattened to a rectangle. Undo restores the original photo.');
    }catch(e){fail(e);}
  }
  // UVDoc flattens a photographed page (perspective and curl) in the page's
  // main image layer, which is replaced by the flattened page at full size.
  async function flattenPageAi(){
    const c=canvas.current;if(!c||busy||loading.current||!designOnly())return;
    const image=mainImage(c);
    if(!image){notify('Open a photo of a page first.');return;}if(image.lockMovementX){notify('Unlock the image layer first.');return;}
    setBusy('Flattening the page with AI…');
    try{
      const {flattenPage}=await import('./browser/ai-tools'),flat=await flattenPage(pageRaster(c,page.width,page.height,[image]));
      const index=c.getObjects().indexOf(image),next=Object.assign(new FabricImage(flat,{left:0,top:0,scaleX:page.width/flat.width,scaleY:page.height/flat.height}),{id:image.id,name:image.name});
      c.remove(image);c.insertAt(index,next);c.requestRenderAll();saveCanvas();setTextScanRevision(r=>r+1);
      notify('Page flattened with AI. Undo restores the original photo.');
    }catch(e){fail(e);}finally{setBusy('');}
  }
  // True redaction of page areas: the PDF page itself (MuPDF removes text,
  // image pixels and drawings) and every layer under the boxes (burned in).
  // Sources no page uses any more are dropped, so a saved project cannot keep
  // the original, and cached OCR text is discarded.
  async function redactAreas(rects:PageRect[]){
    const c=canvas.current,original=page;if(!c||!rects.length||busy||loading.current)return;setBusy('Redacting…');
    try{
      let nextSource=original.source,nextData:string|undefined;
      if(original.source){const result=await redactPdf(original.source,original.index,rects);nextSource=result.id;nextData=result.data;}
      if(pageIdRef.current!==original.id)return;
      const current=capture();
      const pages=current.pages.map(p=>p.id===original.id?{...p,source:nextSource,forms:remainingForms(p.forms??[],rects),thumb:undefined}:p);
      const all={...current.sources,...(nextSource&&nextData?{[nextSource]:nextData}:{})};
      const sanitized=await sanitizeProjectSources({...current,pages,sources:all},sanitizePdf);
      if(pageIdRef.current!==original.id)return;
      const {removed,burned}=burnRedactions(c,rects),artwork=capture().pages.find(p=>p.id===original.id)!.canvas;
      pageOcrRegions.current.clear();setTextRegions([]);
      commit({...sanitized,pages:sanitized.pages.map(p=>p.id===original.id?{...p,canvas:artwork,thumb:undefined}:p)},true,'Redact');setTextScanRevision(r=>r+1);
      notify(`${rects.length} area${rects.length===1?'':'s'} redacted${original.source?' in the PDF':''}${removed+burned?`, ${removed+burned} layer${removed+burned===1?'':'s'} burned in`:''}. The content underneath is removed from exports and saved projects; Undo restores it while this page is open.`);
    }catch(e){fail(e);}finally{setBusy('');}
  }
  // Rectangles for text matches: exact PDF search boxes, or OCR letter positions.
  async function redactHits(hits:RedactionHit[]){
    setRedactOpen(false);const rects:PageRect[]=[];
    const pdfTexts=[...new Set(hits.filter(h=>h.region.kind==='pdf').map(h=>h.match.text))];
    const found=page.source&&pdfTexts.length?await findPdfText(page.source,page.index,pdfTexts):[];
    for(const h of hits){
      if(h.region.kind==='pdf'){const boxes=selectedPdfMatches(h.region,h.match,found[pdfTexts.indexOf(h.match.text)]??[]);rects.push(...boxes.map(b=>({left:b.left-1,top:b.top-1,width:b.width+2,height:b.height+2})));}
      else rects.push(ocrMatchRect(h.region,h.match));
    }
    await redactAreas(rects);
  }
  // Filling a PDF's own field writes a new source PDF (undoable); sources no
  // page uses are dropped so the project does not keep every version.
  async function fillPdf(f:PdfFormField,value:string){
    const original=page;if(!original.source||busy)return;
    try{const result=await fillPdfField(original.source,original.index,f.widget,value);if(pageIdRef.current!==original.id)return;
      const current=capture(),pages=current.pages.map(p=>p.id===original.id?{...p,source:result.id}:p),all={...current.sources,[result.id]:result.data};
      commit({...current,pages,sources:Object.fromEntries(Object.entries(all).filter(([id])=>pages.some(p=>p.source===id)))},true,`Fill ${f.name}`);
    }catch(e){fail(e);}
  }
  // Bide's own form fields live on the page.
  function setForms(next:(forms:FormField[])=>FormField[],label:string){const current=capture();commit({...current,pages:current.pages.map(p=>p.id===pageIdRef.current?{...p,forms:next(p.forms??[])}:p)},false,label);}
  function addFormField(type:FormFieldType){
    const names=[...projectRef.current.pages.flatMap(p=>(p.forms??[]).map(f=>f.name)),...pdfFields.map(f=>f.name)];
    const f=newField(type,page,names,uid());setForms(forms=>[...forms,f],`Add ${f.name}`);setTool('select');notify(`${f.name} added. Drag it into place; fill or rename it under Form fields.`);
  }
  // A page-sized adjustment layer above the selected layer (or on top).
  function addAdjustment(kind:Adjustment['kind']){
    const c=canvas.current;if(!c)return;const above=c.getActiveObject(),index=above?c.getObjects().indexOf(above)+1:c.getObjects().length;
    const layer=Object.assign(new AdjustmentLayer({left:0,top:0,width:page.width,height:page.height,adjustment:structuredClone(adjustmentDefaults[kind])}),{id:uid(),name:adjustmentLabels[kind]});
    c.insertAt(Math.max(0,index),layer);c.setActiveObject(layer);setTool('select');c.requestRenderAll();saveCanvas();
    notify(`${adjustmentLabels[kind]} adjustment layer added. It changes every layer below it; edit it in Properties.`);
  }
  // Real-ESRGAN doubles the image layer's resolution; its size on the page is unchanged.
  async function aiSharpenSelected(){
    const c=canvas.current,image=c?.getActiveObject();if(!c||!(image instanceof FabricImage)||busy)return;setBusy('Sharpening with AI…');
    try{const {element,props}=await aiSharpenImage(image,f=>setBusy(`Sharpening with AI… ${Math.round(f*100)}%`));image.setElement(element);image.set(props);if(image.filters?.length)image.applyFilters();image.setCoords();c.requestRenderAll();saveCanvas();notify('Image sharpened with AI at twice the resolution. Undo restores the original.');}
    catch(e){fail(e);}finally{setBusy('');}
  }

  useLayoutEffect(() => {
    const c = canvas.current; if (!c) return;
    c.backgroundColor = page.source ? '' : page.color;
    sizeCanvas(c, page.width * zoom, page.height * zoom);
    c.setViewportTransform([zoom,0,0,zoom,0,0]); c.requestRenderAll();
    const anchor=zoomAnchor.current,root=workspace.current,bounds=artboard.current?.getBoundingClientRect();
    if(anchor&&root&&bounds){root.scrollLeft+=bounds.left+anchor.x*zoom-anchor.screenX;root.scrollTop+=bounds.top+anchor.y*zoom-anchor.screenY;zoomAnchor.current=null;}
  }, [zoom, page.width, page.height, page.color, page.source, ready]);

  useEffect(()=>{if(tool!=='pen'&&penRef.current){penRef.current=null;setPenPreview(null);}if(tool!=='crop')setCrop(null);},[tool]);
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    c.isDrawingMode = tool === 'brush' || tool === 'highlight'; c.selection = tool === 'select'; c.skipTargetFind = tool !== 'select';
    c.defaultCursor = tool==='zoom'?(zoomOutMode?'zoom-out':'zoom-in'):tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
    if (c.isDrawingMode) {
      const brush = tool==='brush' ? makeBrush(c,brushKind,color,brushSize,brushOpacity) : new PencilBrush(c);
      if(tool!=='brush') {brush.color=tool==='eraser'?'rgba(100,130,150,0.35)':markerColor(highlightColor,highlightOpacity);brush.width=tool==='eraser'?eraserSize:highlightSize;}
      c.freeDrawingBrush = brush;
    }
    if (tool==='marquee'||tool==='lasso'||tool==='wand'||tool==='object'){const target=c.getActiveObject() as Obj|undefined;if(target&&! (target instanceof ActiveSelection))selectionTarget.current=target.id||null;}
    if (tool !== 'select') {const target=c.getActiveObject();if(target&&!(target instanceof ActiveSelection))retouchTarget.current=target as Obj;c.discardActiveObject();}
    c.requestRenderAll();
  }, [tool, zoomOutMode, color, brushSize, brushKind, brushOpacity, eraserSize, highlightColor, highlightSize, highlightOpacity, ready]);

  function updateObject(values: Record<string, unknown>, save = true) {
    const c = canvas.current, o = c?.getActiveObject(); if (!c || !o) return;
    if(isAdjustment(o)&&(values.layerStyle||(values.globalCompositeOperation!==undefined&&values.globalCompositeOperation!=='source-over'))){notify('Adjustment layers use Normal blend mode and their own settings.');return;}
    if(o instanceof Textbox&&o.isEditing)o.exitEditing();
    if (o.lockMovementX && !Object.keys(values).every(key => key === 'name')) { notify('Unlock this layer before editing it.'); return; }
    o.set(values);if(values.text!==undefined&&o instanceof Textbox&&(o as Obj).recognizedKey?.startsWith('ocr:'))fitOneLine(o);
    o.setCoords(); c.requestRenderAll(); refresh(v => v+1); if (save) saveCanvas();if(values.text!==undefined||values.fontFamily!==undefined||values.fontWeight!==undefined||values.fontStyle!==undefined)void validateTextFont(o);
  }
  function addObject(o: Obj, name: string) {
    const c = canvas.current; if (!c) return;
    Object.assign(o, { id: uid(), name }); c.add(o); c.setActiveObject(o); setTool('select'); c.requestRenderAll(); saveCanvas(); syncSelection();
  }
  async function changeTextFont(family:string) {
    const object=canvas.current?.getActiveObject();if(!(object instanceof Textbox))return;
    const request=++fontRequest.current;
    try {await ensureFont(family);if(request!==fontRequest.current||canvas.current?.getActiveObject()!==object)return;
      textFont.current=family;updateObject({fontFamily:family});
    }catch(error){fail(error instanceof Error?error:new Error('Could not load this font.'));}
  }
  // A form's blank (leader dots after a label) gets a text box laid on it,
  // in the label's size and colour, ready to type in; the dots stay. A click
  // on a blank already filled goes back into its text. Left empty, it goes.
  async function fillBlank(blank:Blank){
    const c=canvas.current;if(!c)return;
    const filled=c.getObjects().find(o=>o instanceof Textbox&&(o as Obj).name==='Filled blank'&&Math.abs((o.left??0)-blank.left)<blank.size&&Math.abs((o.top??0)+(o.height??0)-blank.baseline)<blank.size*1.2);
    if(filled instanceof Textbox){c.setActiveObject(filled);filled.enterEditing();c.requestRenderAll();return;}
    const family=fallbackFont(blank.fontName,bundledFonts.map(f=>f.family));try{await ensureFont(family);}catch{}
    const text=new Textbox('',{left:blank.left,top:0,width:blank.width,fontSize:blank.size,fill:blank.color,fontFamily:family});
    // Its baseline a little above the dots', so the value does not sit in them.
    const t=text as Textbox&{_fontSizeMult:number;_fontSizeFraction:number};text.set({top:blank.baseline-blank.size*.18-text.fontSize*t._fontSizeMult*(1-t._fontSizeFraction)});
    addObject(text as Obj,'Filled blank');
    // Done typing, the page's blanks are shown again (they hide while a layer
    // is selected), ready for the next one.
    text.on('editing:exited',()=>{if(!text.text.trim()&&c.getObjects().includes(text))c.remove(text);if(c.getActiveObject()===text)c.discardActiveObject();c.requestRenderAll();saveCanvas();syncSelection();});
    text.enterEditing();c.requestRenderAll();
    notify('Type the value. The dots stay as they are. Escape ends the typing; then click the next blank.');
  }
  function addText() { addObject(new Textbox('Your text', { left: 60, top: 90, width: 300, fontSize: 32, fill: color, fontFamily: textFont.current }), 'Text box'); }
  async function addImage(file: File | string, name = 'Image', at?: {left:number;top:number;width:number}) {
    try {
      const url = typeof file === 'string' ? file : await readDataUrl(file);
      const image = await FabricImage.fromURL(url);
      image.scale(at ? at.width/image.width : Math.min((page.width-100)/image.width,(page.height-120)/image.height,1));
      image.set(at ? {left:at.left,top:at.top} : { left: (page.width-image.getScaledWidth())/2, top: (page.height-image.getScaledHeight())/2 });
      addObject(image, typeof file === 'string' ? name : file.name);
    } catch { fail(new Error('This image could not be opened. Try PNG, JPEG, or WebP.')); }
  }
  async function placeSignature(value:string,drawn:boolean,inkColor:string,ink?:Ink) {
    const target=canvas.current;if(!target||signaturePlacement.current)return;
    const request={target,pageId:pageIdRef.current,load:canvasLoad.current};
    signaturePlacement.current=request;setPlacingSignature(true);
    try {
      const image=drawn?await FabricImage.fromURL(value):undefined;
      const loaded=await request.load;
      if(signaturePlacement.current!==request)return;
      const targetPage=projectRef.current.pages.find(p=>p.id===request.pageId);
      if(!loaded||canvasLoad.current!==request.load||canvas.current!==target||pageIdRef.current!==request.pageId||!targetPage){
        notify('The page changed or could not finish opening. Your signature is still here.');return;
      }
      if(image){
        const at=ink&&placeInk(ink,targetPage.width,targetPage.height);
        image.scale(at?at.width/image.width:Math.min((targetPage.width-100)/image.width,(targetPage.height-120)/image.height,1));
        image.set(at?{left:at.left,top:at.top}:{left:(targetPage.width-image.getScaledWidth())/2,top:(targetPage.height-image.getScaledHeight())/2});
        addObject(image,'Signature');
      }else addObject(new Textbox(value,{left:70,top:targetPage.height-170,width:380,fontFamily:'cursive',fontStyle:'italic',fontSize:44,fill:inkColor}),'Signature');
      setModal(null);
    }catch(error){if(signaturePlacement.current===request)fail(error);}
    finally{if(signaturePlacement.current===request){signaturePlacement.current=null;setPlacingSignature(false);}}
  }
  function removeSelected() {
    if(region?.readOnly)return;
    const c = canvas.current; if (!c) return;
    const selectedObjects = c.getActiveObjects().filter(o => !o.lockMovementX);
    if (!selectedObjects.length) return;
    c.discardActiveObject(); c.remove(...selectedObjects); c.requestRenderAll(); saveCanvas(); syncSelection();
  }
  async function duplicate() {
    const c = canvas.current, o = c?.getActiveObject(); if (!o || !c) return;
    const clone = await o.clone() as Obj; clone.set({ left: clone.left + 18, top: clone.top + 18 });
    if (clone instanceof ActiveSelection) { clone.canvas = c; clone.getObjects().forEach(x => { Object.assign(x, { id: uid() }); c.add(x); }); c.setActiveObject(clone); saveCanvas(); }
    else addObject(clone, `${(o as Obj).name || 'Layer'} copy`);
  }
  function undo(redo = false) {
    // An enabled history control keeps the request while the edited page opens.
    if (loading.current) { void canvasLoad.current.then(loaded=>{if(loaded)undo(redo);}); return; }
    const h = history.current, from = redo ? h.future : h.past, to = redo ? h.past : h.future;
    const next = from.pop(); if (!next) return;
    const labels=historyLabels.current,label=(redo?labels.future:labels.past).pop();if(label!==undefined)(redo?labels.past:labels.future).push(label);
    to.push(projectRef.current); projectRef.current = next; setProject(next);
    if (!next.pages.some(p => p.id === pageId)) setPageId(next.pages[0].id);
    setEpoch(v => v+1); setSaved(false);
  }
  function saveProject() {
    if(initializing){notify('Your saved document is opening. Save it when it is ready.');return;}
    const data = capture();
    download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${safeName(data.name)}.bide`);
    notify('Editable project saved, including original PDFs and images.');
  }
  async function loadProject(file: File) {
    openedByUser.current=true;
    setBusy('Opening project…');
    try {
      const data = parseProject(await file.text());
      if(Object.keys(data.sources).length)await restoreSources(data.sources);
      commit(data,true); setPageId(data.pages[0].id); setPdfHome(false); setModal(null); notify('Project opened.');
      trackMeasurement('document_opened');
      if (entryTool==='compress') exportDialog('pdf','balanced');
      if (entryTool==='merge') setLeftOpen(true);
      setEntryTool(undefined);
    } catch(e) { fail(e); } finally { setBusy(''); }
  }
  async function importWithPassword(file: File) {
    let password: string | undefined;
    while (true) {
      try { return await importDocument(file, password); }
      catch (e) {
        if (!(e instanceof Error) || !/^PASSWORD_(REQUIRED|INCORRECT)$/.test(e.message)) throw e;
        const answer = await new Promise<string | null>(resolve => setPasswordPrompt({ name: file.name, incorrect: e.message === 'PASSWORD_INCORRECT', resolve }));
        setPasswordPrompt(null);
        if (answer === null) throw new Error('Import cancelled.');
        password = answer;
      }
    }
  }
  async function importFiles(files: File[], append: boolean) {
    if (!files.length) return;
    openedByUser.current=true;
    if (files.length === 1 && /\.(bide|folio)$/i.test(files[0].name)) return loadProject(files[0]);
    setBusy(append ? 'Adding documents…' : 'Opening document…');
    try {
      const pages: Page[] = [], sources = { ...(append ? projectRef.current.sources : {}) };
      const notices: string[] = [];
      for (const file of files) {
        if (/\.psd$/i.test(file.name)) {
          setBusy('Reading Photoshop layers…');
          const { importPsd } = await import('./browser/psd');
          const result = await importPsd(file); pages.push(result.page); notices.push(result.notice); continue;
        }
        if (/\.(png|jpe?g|webp)$/i.test(file.name)) {
          pages.push(await imageFilePage(file));
          continue;
        }
        if (!HOSTED_BUILD && /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf)$/i.test(file.name)) setBusy('Loading Office engine & converting locally… First use loads the bundled Office engine.');
        const result = await importWithPassword(file);
        sources[result.id] = result.data;
        result.pages.forEach((p,i) => pages.push({ ...blankPage(p.width,p.height), name: `${file.name.replace(/\.[^.]+$/, '')} · ${i+1}`, source: result.id, index: p.index }));
      }
      const current = capture();
      if (!pages.length) throw new Error('No document pages could be opened.');
      commit({ version: 1, name: append ? current.name : files[0].name.replace(/\.[^.]+$/, ''), pages: append ? [...current.pages,...pages] : pages, sources }, true);
      if (notices.length) setImportNotice(notices.join('\n\n'));
      setPageId(pages[0].id); setPdfHome(false); setModal(null); notify(`${pages.length} ${pages.length === 1 ? 'page' : 'pages'} added. Original PDF content is preserved.`);
      trackMeasurement('document_opened');
      if (entryTool==='compress' && !append) exportDialog('pdf','balanced');
      if (entryTool==='merge') {setLeftOpen(true);notify('Your PDFs are open. Arrange the page thumbnails, then export one PDF.');}
      setEntryTool(undefined);
    } catch(e) { fail(e); } finally { setBusy(''); }
  }
  function openFiles(append = false) { importMode.current = append ? 'append' : 'open'; fileInput.current?.click(); }
  async function tryOcrExample(){
    setBusy('Preparing OCR example…');
    try{
      await ensureFont('Liberation Sans');
      const sample=document.createElement('canvas');sample.width=850;sample.height=320;
      const ctx=sample.getContext('2d')!;ctx.fillStyle='#f8f7f4';ctx.fillRect(0,0,850,320);ctx.fillStyle='#25272d';
      ctx.font='bold 42px "Liberation Sans"';ctx.fillText('Bonjour Martinn',42,82);
      ctx.font='32px "Liberation Sans"';ctx.fillText('Réunion prévue lundi à 10 heures.',42,156);
      ctx.font='28px "Liberation Sans"';ctx.fillStyle='#686b74';ctx.fillText('Document de démonstration',42,222);
      const blob=await new Promise<Blob|null>(resolve=>sample.toBlob(resolve,'image/png'));if(!blob)throw new Error('The example image could not be created.');
      selectWorkspace('photo');setShowDetectedText(true);
      await importFiles([new File([blob],'OCR example.png',{type:'image/png'})],true);
      notify('Example added. Click the detected “Martinn” text and change it to “Martin”.');
    }catch(error){fail(error);}finally{setBusy('');}
  }
  async function runExport(options?: { targetId?: string; format?: string; rotation?: number; range?: string; reimport?: boolean; crop?: CropMargins }) {
    if(initializing){notify('Your saved document is opening. Download it when it is ready.');return;}
    const targetId = options?.targetId || pageId;
    setBusy(options?.reimport ? 'Updating page…' : 'Preparing your export…');
    try {
      // Required user/web fonts must be ready before capturing or exporting.
      await Promise.all(projectRef.current.pages.map(p=>ensureDocumentFonts(p.canvas)));
      if(!await canvasLoad.current)throw canvasLoadError.current??new Error('The page has not finished opening. Try the export again when it is ready.');
      // A picture downloads as the same kind of file, at its own size.
      const picture=format==='image'&&!options?.reimport?imagePage(capture().pages):undefined;
      if (picture && canvas.current) {
        const {blob,ext,width,height}=await sameKindImage(picture,canvas.current);
        void saveExport(blob,`${safeName(picture.name||projectRef.current.name)}.${ext}`);
        trackMeasurement('export_completed',{format:ext});
        setModal(null); notify(`${imageFormats[picture.file!.type].label} ready · ${width} × ${height} · ${(blob.size/1024).toFixed(0)} KB`); return;
      }
      if (format === 'psd' && !options?.reimport) {
        const { exportPsd, needsFlattenedPsd } = await import('./browser/psd');
        const current = capture().pages.find(p => p.id === pageId)!;
        download(await exportPsd(current), `${safeName(current.name)}.psd`);
        trackMeasurement('export_completed',{format:'psd'});
        setModal(null); notify(needsFlattenedPsd(canvas.current?.getObjects()||[])?'PSD exported as a merged appearance to preserve adjustments and compositing. Save .bide to retain editable layers.':'PSD exported with raster layers and supported groups. Save .bide to retain editable text and masks.'); return;
      }
      if (protect && format === 'pdf' && !options?.reimport && (!exportPassword || exportPassword !== passwordConfirmation)) throw new Error('Enter and confirm the same non-empty PDF password.');
      // Searchable: OCR every selected page made of pictures, then add the text invisibly.
      let ocrText:Map<string,{text:string;left:number;top:number;width:number;height:number}[]>|undefined;
      if(searchable&&!options?.reimport&&['pdf','split','txt','docx'].includes(options?.format??format)){
        ocrText=new Map();const all=capture().pages,chosen=[...new Set(selectPages(options?.range??range,all.length))];
        for(const [n,i] of chosen.entries()){const p=all[i];setBusy(`Reading text for search · page ${n+1} of ${chosen.length}…`);ocrText.set(p.id,await searchableText(p,{engine:aiReady?ocr.engine:'tesseract',languages:ocr.languages,script:ocr.script,accurate:ocr.accurate}));}
      }
      const body = { ...await exportPayload(capture(),ocrText), format, compression, range, dpi, ...options, ...(options?.reimport ? { compression: 'lossless' } : {}), password: !options?.reimport && format === 'pdf' && protect ? exportPassword : undefined, keepForms: !options?.reimport && format === 'pdf' && keepForms };
      const blob = await exportInBrowser(body);
      if (options?.reimport) {
        const result = await importDocument(new File([blob], 'rotated.pdf'));
        const updated = { ...projectRef.current, sources: { ...projectRef.current.sources, [result.id]:result.data }, pages: projectRef.current.pages.map(p => p.id === targetId ? { ...p, width: result.pages[0].width, height: result.pages[0].height, source:result.id, index:0, canvas:{ objects:[] }, thumb:undefined } : p) };
        commit(updated,true); setModal(null); notify(options?.crop ? 'Page cropped. Undo restores the original boundary and layers.' : 'Page rotated. Its current artwork is now part of the PDF background. Undo restores editable layers.');
      } else {
        const ext = ['png','jpg','svg','split'].includes(body.format) ? 'zip' : body.format;
        void saveExport(blob,`${safeName(projectRef.current.name)}${body.format === 'split' ? '-pages' : ''}.${ext}`);
        trackMeasurement('export_completed',{format:body.format});
        setModal(null); setExportPassword(''); setPasswordConfirmation(''); notify(`Export ready · ${(blob.size/1024).toFixed(0)} KB`);
      }
    } catch(e) { fail(e); } finally { setBusy(''); }
  }
  async function exportTransparentPng(textOnly=false){
    const c=canvas.current;if(!c)return;const object=c.getActiveObject();
    if(textOnly&&!(object instanceof Textbox))return;
    if(!textOnly&&page.source){notify('Unlock Original PDF first to export its page with transparency.');return;}
    setBusy('Exporting transparent PNG…');
    try{
      let output:HTMLCanvasElement;
      if(textOnly){const b=object!.getBoundingRect();output=object!.toCanvasElement({multiplier:Math.min(3,8192/Math.max(1,b.width,b.height),Math.sqrt(16000000/(Math.max(1,b.width)*Math.max(1,b.height))))});}
      else{const old=c.backgroundColor;try{c.backgroundColor='';output=c.toCanvasElement(Math.min(3,8192/Math.max(page.width,page.height),Math.sqrt(16000000/(page.width*page.height)))/c.getZoom());}finally{c.backgroundColor=old;}}
      const blob=await new Promise<Blob>((resolve,reject)=>output.toBlob(b=>b?resolve(b):reject(new Error('PNG export failed.')),'image/png'));
      download(blob,`${safeName(textOnly?(object as Obj).name||'text':project.name)}-transparent.png`);notify('Transparent PNG exported.');
    }catch(e){fail(e);}finally{setBusy('');}
  }
  function exportDialog(nextFormat = imagePage(projectRef.current.pages)?'image':'pdf', nextCompression = 'lossless', makeSearchable = false) { setFormat(nextFormat); setCompression(nextCompression); setRange(''); setProtect(false); setSearchable(makeSearchable); setExportPassword(''); setPasswordConfirmation(''); setModal('export'); setMenu(null); }
  function addPage() { const p = blankPage(page.width,page.height); p.name = `Page ${project.pages.length+1}`; commit({ ...capture(), pages:[...capture().pages,p] }); setPageId(p.id); }
  function deletePage(target: string = pageId) {
    const current = capture(); if (current.pages.length === 1) return;
    const index = current.pages.findIndex(p => p.id === target); if (index < 0) return;
    const pages = current.pages.filter(p => p.id !== target);
    commit({...current, pages});
    if (target === pageId) setPageId(pages[Math.min(index,pages.length-1)].id);
  }
  function duplicatePage(target: string = pageId) {
    const current = capture(), index = current.pages.findIndex(p => p.id === target); if (index < 0) return;
    const p = {...structuredClone(current.pages[index]), id:uid(), name:`${current.pages[index].name} copy`};
    const pages = [...current.pages]; pages.splice(index+1,0,p); commit({...current,pages}); setPageId(p.id);
  }
  function pageAction(action: string, target: string) {
    setPageMenu(null); if (loading.current || busy) return;
    const index = projectRef.current.pages.findIndex(p => p.id === target); if(index < 0) return;
    if (action === 'delete') deletePage(target);
    else if (action === 'duplicate') duplicatePage(target);
    else if (action === 'left' || action === 'right') void runExport({targetId:target,format:'pdf',rotation:action==='right'?90:270,range:String(index+1),reimport:true});
    else { const current=capture(), pages=[...current.pages]; const [p]=pages.splice(index,1); pages.splice(action==='first'?0:pages.length,0,p); commit({...current,pages}); }
  }
  function reorderPage(from: string, to: string) { const pages = [...capture().pages]; const index = pages.findIndex(p => p.id === from); const [moving] = pages.splice(index,1); pages.splice(pages.findIndex(p => p.id === to),0,moving); commit({ ...capture(), pages }); }
  function moveLayer(direction: 'up' | 'down') { const c = canvas.current, o = c?.getActiveObject(); if (!c || !o) return; direction === 'up' ? c.bringObjectForward(o) : c.sendObjectBackwards(o); saveCanvas(); }
  function toggleLock(o: Obj) { const locked = !o.lockMovementX; o.set({ lockMovementX:locked, lockMovementY:locked, lockScalingX:locked, lockScalingY:locked, lockRotation:locked, hasControls:!locked, editable:!locked }); canvas.current?.requestRenderAll(); saveCanvas(); }
  function groupLayers() { const c=canvas.current; if (!c) return; const objects=c.getActiveObjects(); if(objects.length<2) return; c.discardActiveObject(); c.remove(...objects); addObject(new Group(objects), 'Group'); }
  function ungroupLayers() { const c=canvas.current, o=c?.getActiveObject(); if(!c || !(o instanceof Group) || o instanceof ActiveSelection) return; c.discardActiveObject(); const children=o.removeAll(); c.remove(o); children.forEach(child=>c.add(child)); c.requestRenderAll(); saveCanvas(); }
  function copyToClipboard() {
    if(region?.readOnly){notify('Choose Read text, then Copy text, to copy this PDF area.');return;}
    const c=canvas.current;if(!c)return;
    if(region){
      const object=c.getObjects().find(o=>(o as Obj).id===region.id);if(!object)return;
      try {const patch=selectionCutout(object);clipboard.current=Object.assign(new FabricImage(patch.canvas,{left:patch.left,top:patch.top}),{name:'Selection patch'});copyPending.current=null;clipboardPatch.current=true;notify('Selection copied. Ctrl V pastes it as a new patch layer.');}catch(error){fail(error);}return;
    }
    const o=c.getActiveObject();if(!o){notify('Select an area or layer to copy.');return;}clipboardPatch.current=false;
    const pending=o.clone() as Promise<Obj>;copyPending.current=pending;void pending.then(clone=>{if(copyPending.current===pending){clipboard.current=clone;notify('Layer copied');}}).catch(fail);
  }
  async function pasteFromClipboard() {
    if(region?.readOnly){notify('Deselect this PDF area before pasting a layer.');return;}
    try {const source=copyPending.current?await copyPending.current:clipboard.current;if(!source)return;const clone=await source.clone() as Obj;const offset=clipboardPatch.current?0:20;clone.set({left:clone.left+offset,top:clone.top+offset});setRegion(null);setTool('select');addObject(clone,clipboardPatch.current?'Selection patch':`${source.name||'Layer'} copy`);}catch(error){fail(error);}
  }
  function mergeDown() {
    const c=canvas.current,o=c?.getActiveObject() as Obj|undefined;if(!c||!o)return;const index=c.getObjects().indexOf(o),below=c.getObjects()[index-1] as Obj|undefined;
    if(!below||o instanceof ActiveSelection){notify('Select one layer with another layer below it.');return;}
    if(o.lockMovementX||below.lockMovementX||!o.visible||!below.visible||[o,below].some(x=>x.globalCompositeOperation!=='source-over')){notify('Merge Down needs two visible, unlocked layers using Normal blend mode.');return;}
    try {const image=rasterLayer(pageRaster(c,page.width,page.height,[below,o]),`${below.name||'Layer'} + ${o.name||'patch'}`,uid());if(!image)return;c.discardActiveObject();c.remove(o,below);c.insertAt(index-1,image);c.setActiveObject(image);setLayerMenu(null);setTool('select');saveCanvas();syncSelection();notify('Layers merged. Undo restores both layers.');}catch(error){fail(error);}
  }
  function openWarp() {
    const c=canvas.current,o=c?.getActiveObject() as Obj|undefined;if(!c||!o||o.lockMovementX||o instanceof ActiveSelection){notify('Select one unlocked patch or layer first.');return;}
    try {const trimmed=trimRaster(pageRaster(c,page.width,page.height,[o]));if(trimmed.empty)return;if(trimmed.canvas.width*trimmed.canvas.height>4000000)throw new Error('Warp supports patches up to 4 megapixels. Copy a smaller selection first.');setWarp({source:trimmed.canvas,left:trimmed.left,top:trimmed.top,target:o,pageId});setLayerMenu(null);}catch(error){fail(error);}
  }
  function applyWarp(source:HTMLCanvasElement,dx=0,dy=0) {
    const c=canvas.current;if(!c||!warp||warp.pageId!==pageId)return;const index=c.getObjects().indexOf(warp.target);if(index<0){setWarp(null);return;}
    const image=Object.assign(new FabricImage(source,{left:warp.left+dx,top:warp.top+dy,globalCompositeOperation:warp.target.globalCompositeOperation}),{id:uid(),name:`${warp.target.name||'Layer'} ${warp.mode==='perspective'?'in perspective':'warped'}`});c.discardActiveObject();c.remove(warp.target);c.insertAt(index,image);c.setActiveObject(image);setWarp(null);setTool('select');saveCanvas();syncSelection();
  }
  async function applySelection(mode:'keep'|'hide'|'copy') {
    const c=canvas.current;if(!c||!region||region.readOnly)return;
    const object=c.getObjects().find(o=>(o as Obj).id===region.id) as Obj|undefined;
    if(!object||object.lockMovementX){notify('Choose an unlocked layer.');return;}
    try {
      if(mode==='copy'){
        const patch=selectionCutout(object);const copy=Object.assign(new FabricImage(patch.canvas,{left:patch.left,top:patch.top}),{id:uid(),name:`${object.name||'Layer'} cutout`});c.add(copy);c.setActiveObject(copy);
      } else {
        // A raster layer mask: soft edges survive and it can be painted on later.
        const pixels=selectionPixels(region);object.set({clipPath:layerMaskFromPage(object,mode==='hide'?invertMask(pixels):pixels)});c.setActiveObject(object);
      }
      setRegion(null);setTool('select');c.requestRenderAll();saveCanvas();syncSelection();
      notify(mode==='copy'?'Cutout copied to a new layer.': 'Layer mask applied. Paint it with the Mask brush, or remove it to restore the original.');
    } catch(error){fail(error);} finally {setBusy('');}
  }
  function setImageFilter(kind: string, value?: number) { const o=canvas.current?.getActiveObject(); if (!(o instanceof FabricImage) || o.lockMovementX) return; if(kind==='reset') o.filters=[]; else { const constructors: Record<string, any> = { grayscale: filters.Grayscale, sepia:filters.Sepia, invert:filters.Invert, brightness:filters.Brightness, contrast:filters.Contrast, saturation:filters.Saturation, blur:filters.Blur }; const Filter=constructors[kind]; o.filters=o.filters.filter(f=>f.type.toLowerCase()!==kind); if(Filter && value!==0) o.filters.push(new Filter(value===undefined ? {} : { [kind]:value })); } o.applyFilters(); canvas.current?.requestRenderAll(); saveCanvas(); }
  function addArtboard(index:number){const preset=framePresets[index];if(!preset)return;const next=blankPage(preset.width,preset.height);next.name=preset.name+' artboard';const current=capture();commit({...current,pages:[...current.pages,next]});setPageId(next.id);setTool('select');notify(preset.name+' artboard added as a new page.');}
  function layoutSelection(action:LayoutAction){const c=canvas.current;if(!c)return;const objects=c.getActiveObjects();if(!objects.length||objects.some(o=>o.lockMovementX||o.lockMovementY)){notify('Select unlocked layers first.');return;}
    const offsets=layoutOffsets(objects.map(o=>o.getBoundingRect()),action,{left:0,top:0,width:page.width,height:page.height},layoutGap);
    c.discardActiveObject();objects.forEach((o,i)=>{o.set({left:o.left+offsets[i].x,top:o.top+offsets[i].y});o.setCoords();});c.setActiveObject(objects.length===1?objects[0]:new ActiveSelection(objects,{canvas:c}));c.requestRenderAll();saveCanvas();syncSelection();
  }
  function applyColorStyle(fill:string){setColor(fill);const c=canvas.current;if(!c)return;const objects=c.getActiveObjects();if(objects.some(o=>o.lockMovementX||o.lockMovementY)){notify('Unlock the selected layers first.');return;}objects.forEach(o=>{o.set({fill});o.dirty=true;});if(objects.length){c.requestRenderAll();saveCanvas();syncSelection();}}
  function align(where: string){const o=canvas.current?.getActiveObject();if(!o)return;const offset=layoutOffsets([o.getBoundingRect()],where as LayoutAction,{left:0,top:0,width:page.width,height:page.height})[0];updateObject({left:o.left+offset.x,top:o.top+offset.y});}

  function applyStamp(options: StampOptions) {
    try {
      const current = capture(), indexes = [...new Set(selectPages(options.range, current.pages.length))];
      const pages = current.pages.map((p, index) => {
        const sequence = indexes.indexOf(index); if (sequence < 0) return p;
        const watermark = options.kind === 'watermark';
        const text = watermark ? options.text : options.text.replaceAll('{n}', String(options.start + sequence)).replaceAll('{total}', String(indexes.length)).replaceAll('{page}', String(index + 1));
        const stamp = new Textbox(text, { left: p.width / 2, top: watermark ? p.height / 2 : options.position === 'top' ? 28 : p.height - 28, originX: 'center', originY: 'center', width: Math.max(20, p.width - 60), fontFamily: 'Arial', fontSize: options.size, fill: options.color, opacity: options.opacity / 100, angle: watermark ? options.angle : 0, textAlign: 'center' });
        Object.assign(stamp, { id: uid(), name: watermark ? 'Watermark' : 'Page number' });
        return { ...p, thumb: undefined, canvas: { ...p.canvas, objects: [...((p.canvas.objects || []) as object[]), stamp.toObject()] } };
      });
      commit({ ...current, pages }, true); setModal(null); notify(`Added ${options.kind === 'watermark' ? 'watermarks' : 'page numbers'} to ${indexes.length} pages.`);
    } catch (e) { fail(e); }
  }
  // Layer masks -----------------------------------------------------------
  function withLayer(run:(o:Obj,c:Canvas)=>void){const c=canvas.current,o=c?.getActiveObject() as Obj|undefined;if(!c||!o||o instanceof ActiveSelection)return;if(o.lockMovementX){notify('Unlock this layer first.');return;}run(o,c);c.requestRenderAll();saveCanvas();syncSelection();}
  const addLayerMask=()=>withLayer(o=>{o.set({clipPath:blankLayerMask(o,true)});notify('Layer mask added. Paint it with the Mask brush (Q): Hide paints the layer away, Reveal brings it back.');});
  const invertSelectedMask=()=>withLayer(o=>{if(!hasLayerMask(o))return;invertLayerMask(o.clipPath);o.clipPath.set('dirty',true);o.set('dirty',true);});
  const deleteLayerMask=()=>withLayer(o=>{o.set({clipPath:undefined});});
  // Apply: bake the mask into the layer's pixels (layer style stays live).
  const applyLayerMask=()=>withLayer((o,c)=>{
    if(isAdjustment(o)){notify('Keep an adjustment mask editable; applying it would discard the backdrop.');return;}
    if(!hasLayerMask(o))return;const style=o.layerStyle,index=c.getObjects().indexOf(o);o.layerStyle=undefined;
    try{const image=rasterLayer(pageRaster(c,page.width,page.height,[o]),o.name||'Layer',uid()) as Obj|null;c.remove(o);if(image){image.set({globalCompositeOperation:o.globalCompositeOperation});image.layerStyle=style;c.insertAt(index,image);c.setActiveObject(image);}}
    finally{o.layerStyle=style;}
  });
  const setLayerStyle=(style:LayerStyle|undefined,save=true)=>updateObject({layerStyle:style},save);
  const addEffect=(name:EffectName)=>{const o=canvas.current?.getActiveObject() as Obj|undefined;if(!o)return;setLayerStyle({...o.layerStyle,[name]:{...effectDefaults[name],...o.layerStyle?.[name],enabled:true}});};

  // History panel: go back (negative) or forward (positive) several steps at once.
  function toggleRulers(){setShowRulers(v=>{try{localStorage.setItem('bide-rulers',v?'hidden':'shown');}catch{/* per visit */}return !v;});}
  function jumpHistory(steps:number){for(let i=0;i<Math.abs(steps);i++)undo(steps>0);}
  // Guides live on the page, so they save with it and Undo covers them.
  const guides:Guides=page.guides??{x:[],y:[]};
  function setGuides(next:Guides){const id=pageIdRef.current;commit({...projectRef.current,pages:projectRef.current.pages.map(p=>p.id===id?{...p,guides:next.x.length||next.y.length?next:undefined}:p)});}
  // Pen tool --------------------------------------------------------------
  function finishPen(closed:boolean){
    const st=penRef.current,c=canvas.current;penRef.current=null;setPenPreview(null);if(!st||!c)return;
    const anchors=st.anchors.filter((p,i,a)=>i===0||Math.hypot(p.x-a[i-1].x,p.y-a[i-1].y)>.5);if(anchors.length<2)return;
    const s=penSettings.current,path=new Path(penPathData(anchors,closed),{fill:closed&&s.fill?colorRef.current:'',stroke:s.strokeWidth>0?s.strokeColor:undefined,strokeWidth:s.strokeWidth,strokeLineJoin:'round',strokeLineCap:'round'});
    Object.assign(path,{id:uid(),name:closed?'Shape':'Path'});c.add(path);c.requestRenderAll();saveCanvas();syncSelection();
  }
  // Point editing for a path: fabric's anchor and handle controls replace the box.
  function togglePathEdit(){
    const c=canvas.current,o=c?.getActiveObject();if(!c)return;const current=editingPath.current;
    if(current){current.path.controls=current.controls;current.path.hasBorders=true;editingPath.current=null;}
    if(o instanceof Path&&current?.path!==o){editingPath.current={path:o,controls:o.controls};o.controls=controlsUtils.createPathControls(o,{controlPointStyle:{controlFill:'#ffffff',controlStroke:'#c44c28'},pointStyle:{controlFill:'#c44c28',controlStroke:'#ffffff'}});o.hasBorders=false;}
    // Control positions are cached; recompute them for the new set of controls.
    current?.path.setCoords();if(o instanceof Path)o.setCoords();
    c.requestRenderAll();refresh(v=>v+1);
  }
  // Canvas geometry: page size, crop, trim -----------------------------------
  function pageGeometry(label:string,width:number,height:number,move:(o:FabricObject)=>void,guide:(g:Guides)=>Guides){
    const c=canvas.current;if(!c||loading.current)return;
    c.discardActiveObject();for(const o of c.getObjects()){move(o);o.setCoords();}
    const current=capture(),id=pageIdRef.current,next=guide(guides);
    commit({...current,pages:current.pages.map(p=>p.id===id?{...p,width,height,guides:next.x.length||next.y.length?next:undefined,thumb:undefined}:p)},true,label);
  }
  const designOnly=()=>{if(page.source){notify('This works on image and design pages. For a PDF page use Crop page, or Unlock Original PDF first.');return false;}return true;};
  function resizeImage(width:number,height:number){
    setModal(null);if(!designOnly())return;const sx=width/page.width,sy=height/page.height;
    pageGeometry('Image size',width,height,o=>util.applyTransformToObject(o,util.multiplyTransformMatrices([sx,0,0,sy,0,0],o.calcOwnMatrix())),g=>({x:g.x.map(v=>Math.round(v*sx)),y:g.y.map(v=>Math.round(v*sy))}));
    notify(`Image resized to ${width} × ${height}. Undo restores the original size.`);
  }
  function resizeCanvas(width:number,height:number,anchor:CanvasAnchor){
    setModal(null);if(!designOnly())return;const dx=(width-page.width)*anchor[0],dy=(height-page.height)*anchor[1];
    pageGeometry('Canvas size',width,height,o=>o.set({left:o.left+dx,top:o.top+dy}),g=>({x:g.x.map(v=>v+dx),y:g.y.map(v=>v+dy)}));
  }
  // Crop to a page rectangle, optionally straightening the content first.
  function cropTo(rect:{left:number;top:number;width:number;height:number},angle=0){
    const r={left:Math.round(rect.left),top:Math.round(rect.top),width:Math.max(1,Math.round(rect.width)),height:Math.max(1,Math.round(rect.height))};setCrop(null);
    if(page.source){
      if(angle){notify('Straightening needs an image page. Unlock Original PDF first, or crop without an angle.');return;}
      void runExport({format:'pdf',range:String(project.pages.findIndex(p=>p.id===pageId)+1),crop:{left:r.left,top:r.top,right:Math.max(0,page.width-r.left-r.width),bottom:Math.max(0,page.height-r.top-r.height)},reimport:true});return;
    }
    const pivot=new Point(r.left+r.width/2,r.top+r.height/2),rad=util.degreesToRadians(angle);
    pageGeometry(angle?'Crop and straighten':'Crop',r.width,r.height,o=>{
      if(angle){const center=o.getCenterPoint().rotate(rad,pivot);o.rotate((o.angle+angle)%360);o.setPositionByOrigin(center,'center','center');}
      o.set({left:o.left-r.left,top:o.top-r.top});
    },g=>({x:g.x.map(v=>v-r.left).filter(v=>v>=0&&v<=r.width),y:g.y.map(v=>v-r.top).filter(v=>v>=0&&v<=r.height)}));
    setTool('select');notify(`Cropped to ${r.width} × ${r.height}${angle?`, straightened ${angle}°`:''}. Undo restores the page.`);
  }
  function trimToContent(){
    const c=canvas.current;if(!c||!designOnly())return;
    const t=trimRaster(pageRaster(c,page.width,page.height,c.getObjects().filter(o=>o.visible)));if(t.empty){notify('The page is empty; nothing to trim to.');return;}
    cropTo({left:t.left,top:t.top,width:t.canvas.width,height:t.canvas.height});
  }
  function openPerspective(){openWarp();setWarp(w=>w&&{...w,mode:'perspective'});}

  function setClip(kind: string) {
    const o = canvas.current?.getActiveObject(); if (!o || o.lockMovementX || kind==='layer' || kind==='selection') return;
    const common = { originX: 'center' as const, originY: 'center' as const, left: 0, top: 0 };
    updateObject({ clipPath: kind === 'ellipse' ? new Ellipse({ ...common, rx: o.width / 2, ry: o.height / 2 }) : kind === 'rounded' ? new Rect({ ...common, width: o.width, height: o.height, rx: Math.min(o.width, o.height) * .16, ry: Math.min(o.width, o.height) * .16 }) : undefined });
  }
  const {actions:editorActions,requireLayer,focusSetting,moreActions,documentsActions}=editorCommands({readSelectionText,selectWorkspace,setShowDetectedText,setTextScanRevision:rescanText,setTool,changeZoom,zoomRef,setModal,openFiles,projectInput,saveProject,exportDialog,addText,imageInput,addPage,duplicatePage,pageAction,pageId,undo,duplicate,groupLayers,ungroupLayers,fit,setProtect,page,unlockOriginalPdf,runSelection,region,aiReady,selectSubject,openColorRange,mergeDown,addAdjustment,openWarp,project,selected,canvas,syncSelection,setRegion,copyToClipboard,pasteFromClipboard,setMobilePanel,togglePathEdit,trimToContent,selectionPixels,cropTo,toggleRulers,setShowGuides,guides,setGuides,setSidePanel,openPerspective,addLayerMask,invertSelectedMask,applyLayerMask,deleteLayerMask,addEffect,setLayerStyle,selectionTarget,showMask,removeBackground,exportTransparentPng,aiSharpenSelected,aiRemove,straightenPage,flattenPageAi,textRegions,setRedactOpen,addFormField,setProofOpen,setFindOpen,convertAllDetectedText,updateObject,setView,documentView,setPdfHome,setLeftOpen,setPageId,deletePage,clipboard,copyPending,removeSelected,moveLayer,toggleLock,saveCanvas,align,applySelection,setClip,setImageFilter,changeTextFont,setBrushKind,addArtboard,setLayoutGrid,layoutSelection,colorStyles,applyColorStyle,tool,setEraserSize,setRetouchSize,setHighlightSize,setBrushSize,setSnap,layers});
  const actions:PaletteAction[]=[...editorActions,{label:'Add font files',icon:FolderOpen,hint:'',run:()=>fontInput.current?.click()}];
  const availableActions=(view==='documents'?documentsActions:[...actions,...moreActions]).map(a=>{
    let disabled=a.disabled;
    if(a.label==='Undo'&&!history.current.past.length)disabled='Nothing to undo';
    if(a.label==='Redo'&&!history.current.future.length)disabled='Nothing to redo';
    if(a.label==='Duplicate selection')disabled=requireLayer;
    if(a.label==='Warp selected layer'||a.label==='Merge Down'){
      disabled=requireLayer;
      if(selected instanceof ActiveSelection)disabled='Select a single layer first';
      if(a.label==='Merge Down'&&selected){const objects=canvas.current?.getObjects()||[];const below=objects[objects.indexOf(selected)-1];if(!below)disabled='Select a layer with another layer beneath it';else if([selected,below].some(o=>o.lockMovementX||!o.visible||o.globalCompositeOperation!=='source-over'))disabled='Use two visible, unlocked layers with Normal blend mode';}
    }
    if(a.label==='Group selection'&&(canvas.current?.getActiveObjects().length||0)<2)disabled='Select at least two layers';
    if(a.label==='Ungroup selection'&&(!(selected instanceof Group)||selected instanceof ActiveSelection))disabled='Select a group first';
    if(a.label==='Export current design as PSD'&&page.source)disabled='Open a design page first';
    if(busy||loading.current)disabled='Wait for the current operation to finish';
    return {...commandMetadata(a.label),...a,disabled};
  });
  const filteredActions=searchCommands(availableActions,query);
  function runCommand(action:PaletteAction|undefined) {
    if(!action||action.disabled)return;
    setPalette(false);setPdfHome(false);action.run();
  }
  useEffect(()=>{document.querySelector('.command-list>button.active')?.scrollIntoView({block:'nearest'});},[commandIndex,palette]);
  const actionRef = useRef(actions); actionRef.current=actions;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const input = e.target instanceof HTMLElement && (['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName) || e.target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='k') { e.preventDefault(); setPalette(v=>!v); setQuery(''); setCommandIndex(0); return; }
      if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o') {
        e.preventDefault(); if(modal||palette||busy||loading.current)return;
        if(view!=='documents')actionRef.current.find(a=>a.label==='Open PDF, image or Office file')?.run();
        return;
      }
      if (view==='documents'||(view==='pdf'&&pdfHome)) return;
      if (modal || palette || warp || busy || loading.current) return;
      if (input || (canvas.current?.getActiveObject() as Obj)?.isEditing) return;
      const k=e.key.toLowerCase();
      if(toolRef.current==='pen'&&penRef.current&&(e.key==='Enter'||e.key==='Escape')){e.preventDefault();if(e.key==='Enter')finishPen(false);else{penRef.current=null;setPenPreview(null);}return;}
      if(toolRef.current==='crop'&&cropRef.current&&(e.key==='Enter'||e.key==='Escape')){e.preventDefault();if(e.key==='Enter')cropTo(cropRef.current.rect,cropRef.current.angle);else setCrop(null);return;}
      if((e.ctrlKey||e.metaKey)&&k==='r'){e.preventDefault();toggleRulers();return;}
      if((e.ctrlKey||e.metaKey)&&k===';'){e.preventDefault();setShowGuides(v=>!v);return;}
      if(e.ctrlKey || e.metaKey) {
        const shortcuts: Record<string,string> = { n:'New document', o:'Open PDF, image or Office file', s:'Save editable project', e:e.shiftKey?'Export PDF':'Merge Down', z:e.shiftKey?'Redo':'Undo', y:'Redo', d:'Duplicate selection', g:e.shiftKey?'Ungroup selection':'Group selection', '0':'Fit page to window', '1':'Actual size (100%)', '=':'Zoom in', '+':'Zoom in', '-':'Zoom out', '_':'Zoom out' };
        if(shortcuts[k]) { e.preventDefault(); actionRef.current.find(a=>a.label===shortcuts[k])?.run(); }
        if(k==='a') { e.preventDefault(); const c=canvas.current!; c.setActiveObject(new ActiveSelection(c.getObjects().filter(o=>!o.lockMovementX && o.visible),{canvas:c})); c.requestRenderAll(); syncSelection(); }
        if(k==='i'&&e.shiftKey){e.preventDefault();if(region)runSelection('inverse');return;}
        if(k==='c') {e.preventDefault();copyToClipboard();}
        if(k==='v') {e.preventDefault();void pasteFromClipboard();}
        return;
      }
      if(e.key==='Delete' || e.key==='Backspace') { e.preventDefault(); removeSelected(); }
      if(e.key==='Escape') {retouch.current?.cancel();setLayerMenu(null); setMobilePanel(null); setRegion(null); canvas.current?.discardActiveObject(); canvas.current?.requestRenderAll(); setTool('select'); setMenu(null); }
      if((k==='['||k===']')&&['brush','eraser','highlight','clone','heal'].includes(toolRef.current)){e.preventDefault();const delta=k===']'?2:-2;if(toolRef.current==='clone'||toolRef.current==='heal')setRetouchSize(v=>brushWidth(v+delta));else if(toolRef.current==='eraser')setEraserSize(v=>brushWidth(v+delta));else if(toolRef.current==='highlight')setHighlightSize(v=>Math.min(120,brushWidth(v+delta)));else setBrushSize(v=>brushWidth(v+delta));}
      const chosen=TOOLS.find(t=>t.key.toLowerCase()===k); if(chosen) setTool(chosen.id);
      if(e.code==='Space') { e.preventDefault(); setTool('hand'); }
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) { const o=canvas.current?.getActiveObject(); if(o && !o.lockMovementX) { e.preventDefault(); const d=e.shiftKey?10:1; updateObject({ left:o.left+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0), top:o.top+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0) }); } }
      if(e.key==='?') setModal('shortcuts');
    };
    const up=(e:KeyboardEvent)=>{ if(e.code==='Space' && toolRef.current==='hand') setTool('select'); };
    window.addEventListener('keydown',key); window.addEventListener('keyup',up);
    return ()=>{ window.removeEventListener('keydown',key); window.removeEventListener('keyup',up); };
  }, [modal,palette,busy,page,selected,view,pdfHome,region,warp]);

  const selectedText = selected instanceof Textbox;
  const downloadedFonts=extraFonts('web').map(f=>f.family);
  const selectedImage = selected instanceof FabricImage;
  const pdfTools: PdfTool[] = [{category:'Organize',title:'Merge documents',desc:'Combine PDFs and images into one.',icon:Merge,run:()=>openFiles(true)},{category:'Organize',title:'Split & extract',desc:'Save individual pages or a page range.',icon:Scissors,run:()=>exportDialog('split')},{category:'Organize',title:'Compress PDF',desc:'Balance file size and image quality.',icon:Scaling,run:()=>exportDialog('pdf','balanced')},{category:'Convert',title:'Convert to PDF',desc:HOSTED_BUILD?'Images & text. Office: local edition.':'Word, Excel, PowerPoint, images & text.',icon:FileText,run:()=>openFiles()},{category:'Convert',title:'PDF to images',desc:'Export sharp PNG, JPEG or SVG pages.',icon:FileImage,run:()=>exportDialog('png')},{category:'Convert',title:'Make PDF searchable',desc:'OCR scanned pages into searchable, copyable text.',icon:Search,run:()=>exportDialog('pdf','lossless',true)},{category:'Convert',title:'PDF to Word',desc:'Extract editable text into a DOCX file.',icon:FileText,run:()=>exportDialog('docx')},{category:'Edit',title:'Sign a document',desc:'Draw or type your signature.',icon:PenLine,run:()=>setModal('signature')},{category:'Edit',title:'Add & edit text',desc:'Place, style and resize a text box.',icon:Type,run:()=>{setModal(null);addText();}},{category:'Edit',title:'Watermarks',desc:'Stamp editable text across a page range.',icon:Type,run:()=>setModal('watermark')},{category:'Edit',title:'Page numbers',desc:'Headers, footers and custom numbering.',icon:FileText,run:()=>setModal('numbers')},{category:'Edit',title:'Crop page',desc:'Trim the visible boundary of a page.',icon:Scissors,run:()=>setModal('crop')},{category:'Security',title:'Protect PDF',desc:'Require a password to open the export.',icon:LockKeyhole,run:()=>{exportDialog('pdf');setProtect(true);}},{category:'Security',title:'Unlock PDF',desc:'Open an encrypted PDF with its password.',icon:UnlockKeyhole,run:()=>openFiles()},{category:'Organize',title:'Organize pages',desc:'Add pages. Drag thumbnails to reorder.',icon:Layers,run:()=>{setModal(null);setLeftOpen(true);setMobilePanel('pages');notify(matchMedia('(pointer:coarse)').matches?'Tap ⋯ on a page to rotate, duplicate, move or remove it.':'Drag page thumbnails to reorder. Right-click a page to rotate, duplicate or delete.');}}];

  const menus: Record<string, string[]> = { File:['New document','Open PDF, image or Office file','Add font files','Open editable project','Save editable project','Export PDF','Export current design as PSD'], Edit:['Undo','Redo','Duplicate selection','Group selection','Ungroup selection','Warp selected layer','Merge Down'], Image:['Image size…','Canvas size…','Crop tool','Crop to selection','Trim to content','Perspective distort'], View:['Toggle rulers','Toggle guides','Clear guides','Show history','Fit page to window','Actual size (100%)'], Layer:['Add layer mask','Invert layer mask','Apply layer mask','Delete layer mask','Add layer style: Drop shadow','Add layer style: Stroke','Add layer style: Outer glow','Clear layer style','New adjustment layer: Levels','New adjustment layer: Curves','New adjustment layer: Hue/Saturation','Merge Down'], Select:['Select all pixels','Inverse selection','Select subject with AI','Select color range','Select layer pixels','Magic wand','Deselect everything'], Insert:['Add text box','Place image','Add signature','Add blank page'], Page:['Duplicate current page','Rotate current page clockwise','Fit page to window','Crop current page'], PDF:['Merge documents','Split PDF into pages','Compress PDF','Convert Office or images to PDF','Extract text to Word','Extract plain text','Add watermarks','Add page numbers','Protect PDF with password','Unlock password PDF','Add form field: Text','Add form field: Checkbox','Find & redact (remove personal data)'], Help:['Keyboard shortcuts'] };
  return <div className={`app workspace-${view}`} onDragOver={e=>{ if(view!=='documents'&&e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDraggingFile(true); } }} onDrop={e=>{ if(view!=='documents'&&e.dataTransfer.files.length) { e.preventDefault(); setDraggingFile(false); setPdfHome(false);void importFiles([...e.dataTransfer.files],!(view==='pdf'&&pdfHome&&entryTool)); } }}>
    <input ref={fontInput} type="file" multiple hidden aria-label="Add font files" accept=".ttf,.otf,.woff,.woff2" onChange={e=>void addFonts(e.target.files)}/>
    <input ref={fileInput} type="file" multiple accept={HOSTED_BUILD?'.psd,.pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.txt,.md,.svg,.bide,.folio':'.psd,.pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.doc,.docx,.odt,.rtf,.xls,.xlsx,.ods,.ppt,.pptx,.odp,.txt,.md,.svg,.bide,.folio'} hidden onChange={e=>{ void importFiles([...e.target.files||[]],importMode.current==='append'); e.target.value=''; }}/>
    <input ref={imageInput} type="file" multiple accept="image/png,image/jpeg,image/webp" hidden onChange={e=>{ for(const file of [...e.target.files||[]]) void addImage(file); e.target.value=''; }}/>
    <input ref={projectInput} type="file" accept=".bide,.folio" hidden onChange={e=>{ if(e.target.files?.[0]) void loadProject(e.target.files[0]); e.target.value=''; }}/>
    <header className="topbar"><div className="brand"><img className="brand-logo" src="./brand-logo.svg" alt="bide B logo"/><div className="brand-lockup"><span>bide</span><small>Image &amp; Document Editor</small></div><span className="beta">{PUBLIC_DEMO?'DEMO':SAAS_BUILD?'WEB':'LOCAL'}</span></div><WorkspaceNav active={view} onSelect={selectWorkspace}/><nav className="menubar" aria-label="Application menu" style={{display:view!=='documents'?undefined:'none'}}>{Object.keys(menus).map(label=><div className="menu-wrapper" key={label}><button className={menu===label?'open':''} onClick={()=>setMenu(menu===label?null:label)}>{label}</button>{menu===label && <div className="dropdown">{menus[label].map(name=>{const a=[...actions,...moreActions].find(a=>a.label===name)!;return <button key={name} onClick={()=>{setMenu(null);setPdfHome(false);a.run();}}><a.icon size={14}/><span>{commandLabel(name)}</span><kbd>{a.hint}</kbd></button>;})}</div>}</div>)}</nav><div className="topbar-right">{view!=='documents'&&<PhoneMenu menus={menus} actions={availableActions} run={runCommand}/>}<button className="command-button" onClick={()=>{setPalette(true);setQuery('');setCommandIndex(0);}}><Search size={14}/><span>Find a tool…</span><kbd>Ctrl K</kbd></button><span className="local-status" title="Files stay on this computer"><span/>On your device</span></div></header>
    {menu && <div className="menu-dismiss" onClick={()=>setMenu(null)}/>}
    {PUBLIC_DEMO&&!demoHidden&&<div className="demo-notice"><span>AI OCR available · Models download when needed. Files stay in your browser. Office: local edition.</span><button className="demo-try-ocr" disabled={!!busy} onClick={()=>void tryOcrExample()}>Try OCR</button><a className="demo-download" href={DOWNLOAD_URL}>Download bide</a><a href="https://github.com/AOSPAndroid/Bide" target="_blank" rel="noreferrer">Source</a><button className="demo-close" aria-label="Hide demo notice" onClick={hideDemo}><X size={13}/></button></div>}
    {!HOSTED_BUILD && health.ok && !health.office && !globalThis.isSecureContext && <div className="hosting-notice" role="status">{!globalThis.isSecureContext ? 'HTTP sharing: editing is available. Use trusted HTTPS for Office conversion and reliable downloads; browsers may block HTTP downloads.' : 'Office conversion is unavailable. Ask the host to enable the hosting settings in HOSTING.md.'}</div>}
    <div className="editor-shell" style={{display:view!=='documents'&&!(view==='pdf'&&pdfHome)?'flex':'none'}}>
    <div className={`command-strip${tool==='select'&&!selectedText&&(page.source||page.file)?' reading':''}`}><div className="document-bar"><div className="document-name"><FileText size={16}/><input aria-label="Document name" value={project.name} onChange={e=>commit({...project,name:e.target.value})}/><span className="save-state">{saved?<><Check size={12}/>Saved locally</>:<><span className="unsaved-dot"/>Editing</>}</span></div><div className="document-actions"><button className="secondary open-document" onClick={()=>openFiles()} title="Open files (Ctrl O)"><FolderOpen size={15}/><span className="btn-label">Open files</span></button><button className="secondary save-project" onClick={saveProject} title="Download an editable .bide project (Ctrl S)"><Save size={15}/><span className="btn-label">Save project</span></button><span className="divider"/><IconButton icon={Undo2} label="Undo (Ctrl Z)" onClick={()=>undo()} disabled={!history.current.past.length}/><IconButton icon={Redo2} label="Redo (Ctrl Shift Z)" onClick={()=>undo(true)} disabled={!history.current.future.length}/><span className="divider"/><button className="secondary toolkit-btn" onClick={()=>view==='pdf'?selectWorkspace('pdf'):imageInput.current?.click()}>{view==='pdf'?<><SlidersHorizontal size={15}/><span className="btn-label">All PDF tools</span></>:<><ImagePlus size={15}/><span className="btn-label">Place image</span></>}</button><button className="primary" disabled={initializing} onClick={()=>exportDialog()}><Download size={15}/><span className="btn-label">Export</span><ChevronDown size={13}/></button></div></div>
    <div className="options-bar"><div className="tool-caption"><span className="tool-caption-label">Active tool</span>{TOOLS.find(t=>t.id===tool)?.label || 'Select'}</div><span className="divider"/>{selectedText ? <><select aria-label="Font family" value={selected.fontFamily} onChange={e=>void changeTextFont(e.target.value)}>{yourFonts.length>0&&<optgroup label="Your fonts">{yourFonts.map(f=><option key={f} value={f}>{f}</option>)}</optgroup>}{downloadedFonts.length>0&&<optgroup label="Open fonts">{downloadedFonts.map(f=><option key={f} value={f}>{f}</option>)}</optgroup>}<optgroup label={`Bundled · ${bundledFonts.length} fonts available offline`}>{bundledFonts.map(font=><option key={font.family} value={font.family}>{font.family}</option>)}</optgroup><optgroup label="System fonts · must be installed">{systemFonts.map(x=><option key={x}>{x}</option>)}</optgroup>{selected.fontFamily&&!bundledFonts.some(f=>f.family===selected.fontFamily)&&!systemFonts.includes(selected.fontFamily)&&!yourFonts.includes(selected.fontFamily)&&!downloadedFonts.includes(selected.fontFamily)&&<option value={selected.fontFamily}>{(selected as Obj).pdfOriginalFont&&selected.fontFamily.startsWith('PDFfont-')?(selected as Obj).pdfOriginalFont+' (embedded)':selected.fontFamily}</option>}</select><input className="font-size" aria-label="Font size" type="number" min={4} max={500} value={selected.fontSize} onChange={e=>updateObject({fontSize:Math.max(4,Number(e.target.value))})}/><IconButton icon={Bold} label="Bold" active={selected.fontWeight==='bold'} onClick={()=>updateObject({fontWeight:selected.fontWeight==='bold'?'normal':'bold'})}/><IconButton icon={Italic} label="Italic" active={selected.fontStyle==='italic'} onClick={()=>updateObject({fontStyle:selected.fontStyle==='italic'?'normal':'italic'})}/><IconButton icon={Underline} label="Underline" active={selected.underline} onClick={()=>updateObject({underline:!selected.underline})}/></> : <><label className="check-label"><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/>Snap to page</label><span className="options-hint">{tool==='select'?'':tool==='text'?'Click or drag on the page to add text':tool==='pen'?'Click to add points, drag for curves · click the first point to close · Enter finishes':tool==='crop'?'Enter applies · Esc cancels':tool==='wand'?'Click a colour to select it · Shift adds · Alt subtracts':tool==='gradient'?'Drag across the page; a selection limits the gradient':tool==='bucket'?'Click to fill a colour area with a new layer':tool==='mask'?'Paint the selected layer\'s mask':tool==='zoom'?'Click to zoom · Alt reverses · Drag right/left to zoom':tool==='hand'?'Drag to pan the workspace':'Click and drag on the page'}</span></>}<div className="options-end">{selected instanceof Path&&tool==='select'&&<button className={editingPath.current?.path===selected?'primary':'secondary'} aria-pressed={editingPath.current?.path===selected} onClick={togglePathEdit}>{editingPath.current?.path===selected?'Done editing points':'Edit points'}</button>}{tool==='pen'?<><label className="check-label" title="Closed shapes are filled with the drawing colour"><input type="checkbox" checked={pen.fill} onChange={e=>setPen(p=>({...p,fill:e.target.checked}))}/>Fill</label><label className="marker-setting">Stroke<input type="color" aria-label="Pen stroke color" value={pen.strokeColor} onChange={e=>setPen(p=>({...p,strokeColor:e.target.value}))}/></label><label className="marker-setting">Width<input aria-label="Pen stroke width" className="font-size" type="number" min={0} max={100} value={pen.strokeWidth} onChange={e=>setPen(p=>({...p,strokeWidth:Math.max(0,Math.min(100,Number(e.target.value)||0))}))}/></label>{penPreview&&<button className="secondary" onClick={()=>finishPen(false)}>Finish path</button>}</>
:tool==='crop'?<>{crop?<><span className="muted">{Math.round(crop.rect.width)} × {Math.round(crop.rect.height)}</span><label className="marker-setting" title="Rotate the content to straighten it">Straighten<input aria-label="Straighten angle" className="font-size" type="number" min={-45} max={45} step={.5} value={crop.angle} onChange={e=>setCrop(c=>c&&{...c,angle:Math.max(-45,Math.min(45,Number(e.target.value)||0))})}/>°</label><button className="primary" onClick={()=>cropTo(crop.rect,crop.angle)}>Apply crop</button><button className="secondary" onClick={()=>setCrop(null)}>Cancel</button></>:<span className="muted">Drag over the page to choose the area to keep</span>}</>
:tool==='gradient'?<><select aria-label="Gradient type" value={gradient.type} onChange={e=>setGradient(g=>({...g,type:e.target.value as 'linear'|'radial'}))}><option value="linear">Linear</option><option value="radial">Radial</option></select><label className="marker-setting">From<input type="color" aria-label="Gradient start color" value={color} onChange={e=>setColor(e.target.value)}/></label><label className="marker-setting">To<input type="color" aria-label="Gradient end color" disabled={gradient.toTransparent} value={secondColor} onChange={e=>setSecondColor(e.target.value)}/></label><label className="check-label"><input type="checkbox" checked={gradient.toTransparent} onChange={e=>setGradient(g=>({...g,toTransparent:e.target.checked}))}/>To transparent</label><label className="marker-setting">Opacity<input aria-label="Gradient opacity" className="font-size" type="number" min={1} max={100} value={gradient.opacity} onChange={e=>setGradient(g=>({...g,opacity:Math.min(100,Math.max(1,Number(e.target.value)||1))}))}/>%</label></>
:tool==='bucket'?<><label className="marker-setting">Fill<input type="color" aria-label="Bucket color" value={color} onChange={e=>setColor(e.target.value)}/></label><label className="marker-setting">Tolerance<input aria-label="Bucket tolerance" className="font-size" type="number" min={0} max={255} value={bucket.tolerance} onChange={e=>setBucket(b=>({...b,tolerance:Math.max(0,Math.min(255,Number(e.target.value)||0))}))}/></label><label className="check-label"><input type="checkbox" checked={bucket.contiguous} onChange={e=>setBucket(b=>({...b,contiguous:e.target.checked}))}/>Contiguous</label><label className="check-label"><input type="checkbox" checked={bucket.allLayers} onChange={e=>setBucket(b=>({...b,allLayers:e.target.checked}))}/>All layers</label><label className="marker-setting">Opacity<input aria-label="Bucket opacity" className="font-size" type="number" min={1} max={100} value={bucket.opacity} onChange={e=>setBucket(b=>({...b,opacity:Math.min(100,Math.max(1,Number(e.target.value)||1))}))}/>%</label></>
:tool==='mask'?<><div className="mode-switch" role="group" aria-label="Mask brush mode"><button aria-pressed={!maskBrush.reveal} title="Paint the layer away" onClick={()=>setMaskBrush(m=>({...m,reveal:false}))}>Hide</button><button aria-pressed={maskBrush.reveal} title="Paint the layer back" onClick={()=>setMaskBrush(m=>({...m,reveal:true}))}>Reveal</button></div><label className="marker-setting">Size<input aria-label="Mask brush size" className="font-size" type="number" min={1} max={500} value={maskBrush.size} onChange={e=>setMaskBrush(m=>({...m,size:Math.max(1,Math.min(500,Number(e.target.value)||1))}))}/></label><label className="marker-setting">Soft edge<input aria-label="Mask brush softness" className="font-size" type="number" min={0} max={100} value={maskBrush.softness} onChange={e=>setMaskBrush(m=>({...m,softness:Math.max(0,Math.min(100,Number(e.target.value)||0))}))}/>%</label><label className="marker-setting">Opacity<input aria-label="Mask brush opacity" className="font-size" type="number" min={1} max={100} value={maskBrush.opacity} onChange={e=>setMaskBrush(m=>({...m,opacity:Math.max(1,Math.min(100,Number(e.target.value)||1))}))}/>%</label></>
:tool==='object'?<span className="muted">Click an object to select it with AI. Shift-click adds another, Alt-click removes one. The first click prepares the page (a few seconds).</span>:tool==='wand'?<><label className="marker-setting" title="How different a colour may be and still be selected (0-255)">Tolerance<input aria-label="Wand tolerance" className="font-size" type="number" min={0} max={255} value={wand.tolerance} onChange={e=>setWand(w=>({...w,tolerance:Math.max(0,Math.min(255,Number(e.target.value)||0))}))}/></label><label className="check-label"><input type="checkbox" checked={wand.contiguous} onChange={e=>setWand(w=>({...w,contiguous:e.target.checked}))}/>Contiguous</label><label className="check-label"><input type="checkbox" checked={wand.antiAlias} onChange={e=>setWand(w=>({...w,antiAlias:e.target.checked}))}/>Anti-alias</label><label className="check-label" title="Off: sample only the target layer"><input type="checkbox" checked={wand.allLayers} onChange={e=>setWand(w=>({...w,allLayers:e.target.checked}))}/>All layers</label></>:tool==='zoom'?<><IconButton icon={Plus} label="Zoom tool: zoom in" active={!zoomOutMode} onClick={()=>setZoomOutMode(false)}/><IconButton icon={Minus} label="Zoom tool: zoom out" active={zoomOutMode} onClick={()=>setZoomOutMode(true)}/><button className="secondary" onClick={()=>changeZoom(1)}>100%</button></>:tool==='clone'||tool==='heal'?<><RetouchSource retouch={retouch} page={page}/><label className="marker-setting">Size<input aria-label="Retouch size" className="font-size" type="number" min={1} max={200} value={retouchSize} onChange={e=>setRetouchSize(brushWidth(Number(e.target.value)))}/></label><label className="marker-setting">Soft edge<input aria-label="Retouch softness" className="font-size" type="number" min={0} max={100} value={softness} onChange={e=>setSoftness(Math.min(100,Math.max(0,Number(e.target.value))))}/></label><label className="marker-setting">Opacity<input aria-label="Retouch opacity" className="font-size" type="number" min={1} max={100} value={retouchOpacity} onChange={e=>setRetouchOpacity(Math.min(100,Math.max(1,Number(e.target.value))))}/>%</label></>:tool==='eraser'?<><span className="muted">Erase selected layer</span><label className="marker-setting">Soft edge<input className="font-size" type="number" aria-label="Eraser softness" min={0} max={100} value={softness} onChange={e=>setSoftness(Math.min(100,Math.max(0,Number(e.target.value))))}/>px</label><label className="marker-setting">Size<input aria-label="Eraser size" className="font-size" type="number" min={1} max={200} value={eraserSize} onChange={e=>setEraserSize(brushWidth(Number(e.target.value)))}/></label></>:tool==='highlight'?<><label className="marker-setting">Color<input type="color" aria-label="Highlight color" value={highlightColor} onChange={e=>setHighlightColor(e.target.value)}/></label><label className="marker-setting">Width<input className="font-size" aria-label="Highlight width" type="number" min={1} max={120} value={highlightSize} onChange={e=>setHighlightSize(Math.min(120,Math.max(1,Number(e.target.value))))}/></label><label className="marker-setting">Opacity<input className="font-size" aria-label="Highlight opacity" type="number" min={5} max={90} value={highlightOpacity} onChange={e=>setHighlightOpacity(Math.min(90,Math.max(5,Number(e.target.value))))}/> %</label></>:<><span className="muted">Fill</span><input type="color" aria-label="Fill color" value={selected && typeof selected.fill==='string' && /^#[0-9a-f]{6}$/i.test(selected.fill)?selected.fill:color} onChange={e=>{setColor(e.target.value);if(selected)updateObject({fill:e.target.value});}}/>{tool==='brush' && <><select aria-label="Brush style" value={brushKind} onChange={e=>setBrushKind(e.target.value as BrushKind)}>{Object.entries(brushNames).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><label className="marker-setting">Size<input aria-label="Brush size" className="font-size" type="number" min={1} max={200} value={brushSize} onChange={e=>setBrushSize(brushWidth(Number(e.target.value)))}/></label><label className="marker-setting">Opacity<input aria-label="Brush opacity" className="font-size" type="number" min={5} max={100} value={brushOpacity} onChange={e=>setBrushOpacity(Math.min(100,Math.max(5,Number(e.target.value))))}/>%</label></>}</>}<span className="divider"/><div className="header-zoom"><IconButton icon={Minus} label="Decrease zoom" onClick={()=>changeZoom(zoomRef.current/1.2)}/><input key={zoom} aria-label="Zoom percentage" type="number" min={10} max={800} defaultValue={Math.round(zoom*100)} onBlur={e=>changeZoom(Number(e.target.value)/100)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/><span>%</span><IconButton icon={Plus} label="Increase zoom" onClick={()=>changeZoom(zoomRef.current*1.2)}/></div><IconButton icon={Maximize} label="Fit page (Ctrl 0)" onClick={()=>fit()}/></div></div></div>
    <main className="workspace-layout" data-panel={mobilePanel||undefined}><ToolRail tool={tool} setTool={setTool} ai={aiReady} color={color} setColor={setColor} shortcuts={()=>setModal('shortcuts')}/>
    {leftOpen && <aside className="pages-panel"><div className="panel-heading"><span>Pages <b>{project.pages.length}</b></span><IconButton icon={PanelLeftClose} label="Hide pages" onClick={()=>{setLeftOpen(false);setMobilePanel(null);}}/></div><p className="panel-guide">Drag to reorder. Use the page menu for actions.</p><div className="page-list">{project.pages.map((p,i)=><div className="page-card-wrap" key={p.id}><button onContextMenu={e=>{e.preventDefault();if(!loading.current&&!busy)setPageMenu({id:p.id,x:e.clientX,y:e.clientY});}} className={`page-card ${p.id===pageId?'active':''}`} key={p.id} onClick={()=>{if(!loading.current){setPageId(p.id);setMobilePanel(null);}}} draggable onDragStart={()=>setPageDrag(p.id)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(pageDrag && pageDrag!==p.id)reorderPage(pageDrag,p.id);setPageDrag(null);}}><div className="page-preview" style={{aspectRatio:`${p.width}/${p.height}`,background:p.color}}>{p.source && <PDFPreview source={p.source} index={p.index} scale={0.25} lazy/>}{p.thumb && <img src={p.thumb} alt=""/>}{!p.source&&!p.thumb&&<span className="page-placeholder">{i===0?'Aa':''}</span>}</div><div className="page-caption"><span>{String(i+1).padStart(2,'0')}</span><span>{p.name}</span><GripVertical size={12}/></div></button><button className="page-more" aria-label={`Page ${i+1} actions`} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();if(!loading.current&&!busy)setPageMenu({id:p.id,x:r.right,y:r.bottom});}}><MoreHorizontal size={16}/></button></div>)}</div><div className="page-panel-bottom"><button onClick={addPage}><Plus size={14}/>Add page</button><button onClick={()=>openFiles(true)}><Merge size={14}/>Import & merge</button></div></aside>}
    {welcome&&project.pages.length===1&&!page.source&&!page.file&&project.name==='A fresh perspective'&&<div className="welcome-card" role="dialog" aria-label="Welcome"><strong>Edit the text of any scan, photo or PDF</strong><span>Open a file, then {matchMedia('(pointer:coarse)').matches?'tap':'click'} a line to change it. It stays on your device.</span><div><button className="primary" onClick={()=>{setWelcome(false);openFiles();}}>Open a file</button><button className="secondary" onClick={()=>setWelcome(false)}>Explore the example</button></div></div>}
    <section className="canvas-area">{(page.source||textScanStatus)&&<TextDetectionBar yourFonts={yourFonts} webFonts={downloadedFonts} onAddFont={()=>fontInput.current?.click()} ai={!!aiReady} status={textScanStatus} regions={textRegions} show={showDetectedText} onShow={setShowDetectedText} settings={ocr} onChange={patch=>{if(patch.font)ocrFontChosen.current=true;if(patch.languages)storeOcrLanguages(patch.languages);setOcr(o=>({...o,...patch}));}} scanning={!!busy||textScanStatus.includes('…')} onConvertAll={()=>void convertAllDetectedText()} onFindReplace={()=>setFindOpen(true)} onProofread={()=>setProofOpen(true)} tilt={tilt?.pageId===page.id&&textRegions.some(r=>r.kind==='ocr')?tiltLabel(tilt.tilt):undefined} onStraighten={()=>tilt&&void straightenPage(tilt.tilt)} onRescan={()=>{setShowDetectedText(true);rescanText(v=>v+1);}}/>}{(tool==='marquee'||tool==='lasso'||tool==='wand'||tool==='object'||region)&&<SelectionBar readOnlyArea={!!region?.readOnly} hasRegion={!!region} busy={!!busy} ai={!!aiReady} pdf={!!page.source} canPaste={!!clipboard.current||!!copyPending.current} mode={selectMode} onMode={setSelectMode} run={runSelection}/>}<div className="canvas-tab"><button className="small-pages-button" onClick={()=>{setLeftOpen(true);setMobilePanel(mobilePanel==='pages'?null:'pages');}}><Layers size={14}/>Pages</button><button className="small-properties-button" onClick={()=>setMobilePanel(mobilePanel==='properties'?null:'properties')}><Settings2 size={14}/>Properties</button><FileText size={13}/><span>{project.name || 'Untitled'}</span><span className="tab-badge">{page.source?'PDF':'DESIGN'}</span><span className="tab-page">{project.pages.findIndex(p=>p.id===pageId)+1} / {project.pages.length}</span>{!leftOpen&&<button onClick={()=>setLeftOpen(true)}><Layers size={13}/>Show pages</button>}</div><Rulers show={showRulers} zoom={zoom} width={page.width} height={page.height} workspace={workspace} artboard={artboard} onAdd={(axis,v)=>{setShowGuides(true);setGuides({...guides,[axis]:[...guides[axis],v]});}}><div ref={workspace} className={`canvas-workspace ${tool==='hand'?'panning':''}`} ><div className="artboard-wrap"><div className="artboard-label"><span>{page.name}</span><span>{Math.round(page.width)} × {Math.round(page.height)}</span></div><div ref={artboard} className="artboard" style={{width:page.width*zoom,height:page.height*zoom,backgroundColor:page.color,backgroundImage:page.color==='transparent'?'conic-gradient(#e2e8ed 25%, white 0 50%, #e2e8ed 0 75%, white 0)':undefined,backgroundSize:'16px 16px'}}>{page.source&&<PDFPreview className="pdf-background" source={page.source} index={page.index} scale={editorPreviewScale(zoom,window.devicePixelRatio)} alt="Original PDF page"/>}<div className="canvas-host"><canvas ref={canvasEl}/></div>{showGuides&&(guides.x.length>0||guides.y.length>0)&&<GuideLayer guides={guides} zoom={zoom} width={page.width} height={page.height} onChange={setGuides}/>}{penPreview&&<svg className="pen-preview" viewBox={`0 0 ${page.width} ${page.height}`} aria-label="Path being drawn"><path d={penPathData(penPreview.anchors)+(penPreview.cursor&&penRef.current&&!penRef.current.dragging?` L ${penPreview.cursor.x} ${penPreview.cursor.y}`:'')} fill="none" stroke="#c44c28" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>{penPreview.anchors.map((a,i)=><g key={i}>{a.out&&<><line x1={a.in!.x} y1={a.in!.y} x2={a.out.x} y2={a.out.y} stroke="#c44c28" strokeWidth="1" vectorEffect="non-scaling-stroke"/><circle cx={a.out.x} cy={a.out.y} r={3/zoom} fill="#c44c28"/><circle cx={a.in!.x} cy={a.in!.y} r={3/zoom} fill="#c44c28"/></>}<rect x={a.x-3.5/zoom} y={a.y-3.5/zoom} width={7/zoom} height={7/zoom} fill={i===0?'#c44c28':'white'} stroke="#25272d" strokeWidth="1" vectorEffect="non-scaling-stroke"/></g>)}</svg>}{crop&&(()=>{const r=crop.rect,cx=r.left+r.width/2,cy=r.top+r.height/2,a=-crop.angle*Math.PI/180,pts=[[r.left,r.top],[r.left+r.width,r.top],[r.left+r.width,r.top+r.height],[r.left,r.top+r.height]].map(([x,y])=>`${cx+(x-cx)*Math.cos(a)-(y-cy)*Math.sin(a)} ${cy+(x-cx)*Math.sin(a)+(y-cy)*Math.cos(a)}`);
      return <svg className="crop-overlay" viewBox={`0 0 ${page.width} ${page.height}`} aria-label="Crop area"><path fillRule="evenodd" fill="#25272d80" d={`M0 0H${page.width}V${page.height}H0Z M${pts.join('L')}Z`}/><path d={`M${pts.join('L')}Z`} fill="none" stroke="white" strokeWidth="1.5" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/></svg>;})()}{(pdfFields.length>0||(page.forms?.length??0)>0)&&<FormOverlay pdfFields={pdfFields} fields={page.forms??[]} zoom={zoom} editable={tool==='select'} move={(id,box)=>setForms(forms=>forms.map(f=>f.id===id?{...f,...box}:f),'Move form field')}/>}{showDetectedText&&(tool==='select'||tool==='text')&&!selected&&<div className="detected-text-overlay" aria-label="Detected text regions">{textRegions.map(r=><button key={r.id} className={isUncertain(r)?'uncertain':undefined} aria-label={`Edit detected text: ${r.text.slice(0,80)}`} title={`${r.text}${doubtfulLetters(r).length?` · Check the underlined letters`:''}${isUncertain(r)?` · ${r.doubt??`Low OCR confidence (${Math.round(r.confidence!)}%), check the recognized text`}`:''} · ${r.fontData?'Embedded font: '+r.fontName:r.kind==='ocr'?'OCR: font needs matching':'Font: '+r.fontName+' (closest available match)'}`} style={fieldBox(r,zoom)} onClick={event=>{const bounds=artboard.current?.getBoundingClientRect(),at=event.detail&&bounds?.width&&bounds.height?{x:(event.clientX-bounds.left)*page.width/bounds.width,y:(event.clientY-bounds.top)*page.height/bounds.height}:undefined,target=at?closestTextRegion(textRegions,at.x,at.y,r):r;const blank=blankOf(target,textRegions,at?.x);if(blank&&(blank.whole||blank.hit)){void fillBlank(blank);return;}const touch=(event.nativeEvent as PointerEvent).pointerType==='touch';if((target.kind==='pdf'||ocr.editMode==='letters')&&(!at||touch)){openTextEdit(target);return;}if(target.kind==='pdf'||ocr.editMode==='letters'){void ensureFont(fallbackFont(target.fontName,bundledFonts.map(f=>f.family))).catch(()=>{});setInlineEdit({region:target,caret:caretAt(target,at?.x)});}else void editDetectedText(target);}}>{r.glyphs&&doubtMarks(r).map((g,i)=><span key={i} className="doubt-mark" style={{left:(g.x0-r.left)*zoom+(fieldBox(r,zoom).width-r.width*zoom)/2,width:Math.max(3,(g.x1-g.x0)*zoom)}}/>)}</button>)}{inlineEdit&&<InlineTextEdit key={inlineEdit.region.id} region={inlineEdit.region} zoom={zoom} caret={inlineEdit.caret} pending={!!busy} family={fallbackFont(inlineEdit.region.fontName,bundledFonts.map(f=>f.family))} apply={text=>void applyInline(inlineEdit.region,text)} cancel={()=>setInlineEdit(null)}/>}</div>}{layoutGrid&&<div aria-label="Layout grid guides" className="design-grid-overlay" style={{backgroundSize:`${gridSize*zoom}px ${gridSize*zoom}px`}}/>}{region&&<svg className="selection-outline" viewBox={`0 0 ${page.width} ${page.height}`} aria-label="Selection outline">{[region.outline,outlineOf(region.points)].filter(Boolean).map((d,i)=><g key={i}><path d={d} fill="none" stroke="white" strokeWidth="3" vectorEffect="non-scaling-stroke"/><path className="ants" d={d} fill="none" stroke="#25272d" strokeWidth="1.5" strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/></g>)}</svg>}</div><div className="artboard-below"><span>Double-click text to edit</span><span>Space to pan · Ctrl K for commands</span></div></div></div></Rulers><div className="canvas-footer"><div><span className="engine-dot"/><span>{tool==='select'?'Select an object to start editing':TOOLS.find(t=>t.id===tool)?.label}</span></div><div className="zoom-controls"><IconButton icon={Minus} label="Zoom out" onClick={()=>changeZoom(zoomRef.current/1.2)}/><button onClick={()=>changeZoom(1)} title="Reset to 100%">{Math.round(zoom*100)}%</button><IconButton icon={Plus} label="Zoom in" onClick={()=>changeZoom(zoomRef.current*1.2)}/><span className="divider"/><IconButton icon={Maximize} label="Fit to screen" onClick={()=>fit()}/></div></div></section>
    <aside className="inspector"><div className="panel-heading"><span><Settings2 size={14}/>Properties</span><span className="panel-context">{selected?'Selection':'Page'}</span><button className="close-small-properties" aria-label="Close properties" onClick={()=>setMobilePanel(null)}><X size={15}/></button></div><div className="properties-content"><DesignTools count={canvas.current?.getActiveObjects().length||0} locked={!!canvas.current?.getActiveObjects().some(o=>o.lockMovementX||o.lockMovementY)} grid={layoutGrid} gridSize={gridSize} gap={layoutGap} styles={colorStyles} color={typeof selected?.fill==='string'&&/^#[0-9a-f]{6}$/i.test(selected.fill)?selected.fill:color} onFrame={addArtboard} onLayout={layoutSelection} onGrid={()=>setLayoutGrid(v=>!v)} onGridSize={setGridSize} onGap={setLayoutGap} onColor={applyColorStyle} onSaveStyle={name=>storeColorStyles([...colorStyles,{name,color:typeof selected?.fill==='string'&&/^#[0-9a-f]{6}$/i.test(selected.fill)?selected.fill:color}])} onRemoveStyle={index=>storeColorStyles(colorStyles.filter((_,i)=>i!==index))}/>{selected ? <><div className="selected-heading"><span className="object-icon">{selectedText?<Type size={17}/>:selectedImage?<FileImage size={17}/>:<Square size={17}/>}</span><div><input aria-label="Layer name" value={selected.name||selected.type} onChange={e=>updateObject({name:e.target.value})}/><span>{selectedText?'Editable text':selectedImage?'Image layer':selected.type==='activeselection'?'Multiple layers':'Canvas object'}</span></div></div><div className="property-section"><div className="section-label">TRANSFORM<LockKeyhole size={11}/></div><div className="field-grid"><Field label="X" value={selected.left} onChange={v=>updateObject({left:v})}/><Field label="Y" value={selected.top} onChange={v=>updateObject({top:v})}/><Field label="Width" value={selected.getScaledWidth()} min={1} onChange={v=>updateObject(selectedText?{width:v/selected.scaleX}:{scaleX:v/(selected.width||1)})}/><Field label="Height" value={selected.getScaledHeight()} min={1} onChange={v=>updateObject({scaleY:v/(selected.height||1)})}/><Field label="Angle" value={selected.angle} onChange={v=>updateObject({angle:v})}/><Field label="Skew X" value={selected.skewX} min={-80} max={80} onChange={v=>updateObject({skewX:v})}/><Field label="Skew Y" value={selected.skewY} min={-80} max={80} onChange={v=>updateObject({skewY:v})}/><Field label="Opacity %" value={selected.opacity*100} min={0} max={100} onChange={v=>updateObject({opacity:v/100})}/></div><div className="alignment-buttons"><button onClick={()=>align('left')} title="Align to page left">Left</button><button onClick={()=>align('center')} title="Center on page">Center</button><button onClick={()=>align('right')} title="Align to page right">Right</button><button onClick={()=>updateObject({flipX:!selected.flipX})} title="Flip horizontally">Flip H</button><button onClick={()=>updateObject({flipY:!selected.flipY})} title="Flip vertically">Flip V</button></div></div>
    {isAdjustment(selected)&&<AdjustmentPanel adjustment={selected.adjustment} onChange={a=>updateObject({adjustment:a})}/>}
    {selected instanceof Rect&&!isAdjustment(selected)&&<div className="property-section"><Field label="Corner radius" min={0} max={Math.min(selected.width,selected.height)/2} value={selected.rx} onChange={v=>updateObject({rx:v,ry:v})}/></div>}{selectedText && <div className="property-section"><div className="section-label">TEXT</div>{systemFonts.includes(selected.fontFamily)&&<p className="fine-print">System fonts use this PC’s installation. Workplace font text is rasterized on PDF/SVG export to preserve its appearance; save .bide to keep it editable.</p>}{(selected as Obj).pdfOriginalFont&&<p className="fine-print">{selected.fontFamily.startsWith('PDFfont-')?'Original embedded font: ':'Suggested font for: '}{(selected as Obj).pdfOriginalFont}</p>}<label className="stacked-label">Text softness · {((selected as Obj).textSoftness||0).toFixed(2)} px<input aria-label="Text softness" type="range" min="0" max="2" step="0.05" value={(selected as Obj).textSoftness||0} onChange={e=>updateObject({textSoftness:Number(e.target.value),objectCaching:false})}/></label><div className="selection-actions"><button onClick={()=>updateObject({textSoftness:0,objectCaching:false})}>Crisp</button><button onClick={()=>updateObject({textSoftness:.35,objectCaching:false})}>Slightly soft</button></div><p className="fine-print">Match scanned text by adjusting softness and fill color. Softened text exports as an image; save .bide to keep it editable.</p><label className="color-field"><input type="color" aria-label="Text box background color" value={selected.textBackgroundColor&&/^#[a-f\d]{6}$/i.test(selected.textBackgroundColor)?selected.textBackgroundColor:'#ffffff'} onChange={e=>updateObject({textBackgroundColor:e.target.value})}/><span>Text background</span><button onClick={()=>updateObject({textBackgroundColor:''})}>Transparent</button></label><button onClick={()=>void exportTransparentPng(true)}>Export text as transparent PNG</button><textarea aria-label="Text content" value={selected.text||''} onChange={e=>updateObject({text:e.target.value})}/><div className="field-grid"><select aria-label="Text alignment" value={selected.textAlign} onChange={e=>updateObject({textAlign:e.target.value})}>{['left','center','right','justify'].map(x=><option key={x}>{x}</option>)}</select><Field label="Letter spacing" value={(selected as Textbox).charSpacing||0} min={-200} max={1000} step={10} onChange={v=>updateObject({charSpacing:v})}/><Field label="Line height" value={(selected as Textbox).lineHeight} min={0.6} max={4} step={0.1} onChange={v=>updateObject({lineHeight:v})}/></div></div>}
    <div className="property-section"><div className="section-label">APPEARANCE</div><label className="stacked-label">Blend mode<select aria-label="Layer blend mode" disabled={!!page.source||isAdjustment(selected)} value={selected.globalCompositeOperation} onChange={e=>updateObject({globalCompositeOperation:e.target.value})}>{Object.entries(blendModes).map(([name,value])=><option key={name} value={value}>{name}</option>)}</select></label><p className="fine-print">{page.source?'Blend modes are available on design pages.':'Blended pages are rasterized on PDF/image export; .bide keeps all layers.'}</p><label className="stacked-label">Shape mask<select aria-label="Shape mask" value={hasLayerMask(selected)?'layer':selected.clipPath instanceof Path?'selection':selected.clipPath instanceof Ellipse?'ellipse':selected.clipPath?'rounded':'none'} onChange={e=>setClip(e.target.value)}><option value="none">None · remove mask</option>{hasLayerMask(selected)&&<option value="layer">Layer mask (painted)</option>}{selected.clipPath instanceof Path&&<option value="selection">Selection mask</option>}<option value="ellipse">Ellipse</option><option value="rounded">Rounded rectangle</option></select></label><label className="color-field"><input type="color" aria-label="Object fill" value={typeof selected.fill==='string'&&/^#[a-f\d]{6}$/i.test(selected.fill)?selected.fill:'#173e33'} onChange={e=>updateObject({fill:e.target.value})}/><span>Fill color</span><button onClick={()=>updateObject({fill:'transparent'})}>None</button></label><div className="field-grid"><label className="color-field"><input type="color" aria-label="Stroke color" value={typeof selected.stroke==='string'&&/^#[a-f\d]{6}$/i.test(selected.stroke)?selected.stroke:'#173e33'} onChange={e=>updateObject({stroke:e.target.value,strokeWidth:Math.max(selected.strokeWidth,1)})}/><span>Stroke</span></label><Field label="Width" value={selected.strokeWidth} min={0} max={100} onChange={v=>updateObject({strokeWidth:v})}/></div></div>
    <LayerStylePanel style={selected.layerStyle} disabled={!!selected.lockMovementX||isAdjustment(selected)} onChange={setLayerStyle}/>
    {!(selected instanceof ActiveSelection)&&<div className="property-section"><div className="section-label">LAYER MASK</div>{hasLayerMask(selected)?<div className="selection-actions"><button onClick={()=>setTool('mask')} title="Paint the mask (Q)">Paint</button><button onClick={invertSelectedMask}>Invert</button><button disabled={isAdjustment(selected)} onClick={applyLayerMask} title="Bake the mask into the pixels">Apply</button><button onClick={deleteLayerMask}>Delete</button></div>:<div className="selection-actions"><button disabled={!!selected.lockMovementX} onClick={addLayerMask}>Add mask</button><button disabled={!region||!!selected.lockMovementX} onClick={()=>runSelection('keep')}>From selection</button></div>}</div>}
    {selected&&(selected as Obj&{drawnFace?:LetterFace}).drawnFace&&textRegions.some(r=>r.layer===(selected as Obj).id)&&(()=>{const face=(selected as Obj&{drawnFace:LetterFace}).drawnFace,ink=(selected as Obj&{drawnInk?:number}).drawnInk??1;return <div className="property-section"><div className="section-label">DRAWN LETTERS</div><p className="fine-print">Letters this page could not lend were drawn in {face.family}. Adjust them until they sit with their neighbours.</p>
      <ReleaseSlider label="Drawn letters softness" min={0} max={1.5} step={.05} value={Math.round(face.softness*20)/20} disabled={!!busy} format={v=>v===0?'crisp':v.toFixed(2)} onCommit={v=>void redrawLetters(selected as Obj,{softness:v})}/>
      <ReleaseSlider label="Drawn letters ink" min={60} max={140} step={1} value={Math.round(ink*100)} disabled={!!busy} format={v=>`${v}%`} onCommit={v=>void redrawLetters(selected as Obj,{ink:v/100})}/></div>;})()}
    {selectedImage && <div className="property-section"><div className="section-label">IMAGE ADJUSTMENTS</div>{aiReady&&<button className="secondary" disabled={!!busy} title="Double the resolution and sharpen with AI (Real-ESRGAN). Best for small or blurry images." onClick={()=>void aiSharpenSelected()}>Sharpen with AI (2×)</button>}{['brightness','contrast','saturation','blur'].map(kind=><label className="slider-field" key={kind}><span>{kind}</span><input aria-label={kind} type="range" min={kind==='blur'?0:-1} max={1} step={0.05} value={(selected.filters.find(f=>f.type.toLowerCase()===kind) as any)?.[kind] || 0} onChange={e=>setImageFilter(kind,Number(e.target.value))}/></label>)}<div className="filter-buttons">{['grayscale','sepia','invert','reset'].map(kind=><button key={kind} onClick={()=>setImageFilter(kind)}>{kind}</button>)}</div><details><summary>Crop image</summary><div className="field-grid"><Field label="Crop X" value={selected.cropX} min={0} max={selected.getOriginalSize().width-1} onChange={v=>updateObject({cropX:v,width:Math.min(selected.width,selected.getOriginalSize().width-v)})}/><Field label="Crop Y" value={selected.cropY} min={0} max={selected.getOriginalSize().height-1} onChange={v=>updateObject({cropY:v,height:Math.min(selected.height,selected.getOriginalSize().height-v)})}/><Field label="Crop width" value={selected.width} min={1} max={selected.getOriginalSize().width-selected.cropX} onChange={v=>updateObject({width:v})}/><Field label="Crop height" value={selected.height} min={1} max={selected.getOriginalSize().height-selected.cropY} onChange={v=>updateObject({height:v})}/></div></details></div>}
    <div className="selection-actions"><button onClick={duplicate}><Copy size={13}/>Duplicate</button><button onClick={removeSelected}><Trash2 size={13}/>Delete</button></div></> : <>{showDetectedText&&textRegions.length>0&&<div className="text-guide"><strong>{textRegions.length} {textRegions.length===1?'line':'lines'} of text found</strong><span>Click an outlined line on the page to change its text.</span><div className="selection-actions"><button onClick={()=>setFindOpen(true)}>Find & replace</button><button onClick={()=>setProofOpen(true)}>Proofread</button></div></div>}<div className="selected-heading"><span className="object-icon"><FileText size={17}/></span><div><strong>Document canvas</strong><span>{page.source?'PDF page with editable overlays':'A space for your next idea'}</span></div></div><div className="property-section"><div className="section-label">PAGE</div><div className="field-grid"><Field label="Width" value={page.width} min={50} max={5000} onChange={v=>commit({...project,pages:project.pages.map(p=>p.id===pageId?{...p,width:v}:p)})}/><Field label="Height" value={page.height} min={50} max={5000} onChange={v=>commit({...project,pages:project.pages.map(p=>p.id===pageId?{...p,height:v}:p)})}/></div><label className="color-field"><input type="color" aria-label="Page background" value={page.color} disabled={!!page.source} onChange={e=>commit({...project,pages:project.pages.map(p=>p.id===pageId?{...p,color:e.target.value}:p)})}/><span>Page background</span></label></div><div className="quick-insert"><div className="section-label">MAKE IT YOURS</div><button onClick={addText}><Type size={16}/><span>Add a text box</span><Plus size={13}/></button><button onClick={()=>imageInput.current?.click()}><ImagePlus size={16}/><span>Place an image</span><Plus size={13}/></button><button onClick={()=>setModal('signature')}><PenLine size={16}/><span>Add your signature</span><Plus size={13}/></button></div><FormPanel pdfFields={pdfFields} fields={page.forms??[]} fillPdf={(f,v)=>void fillPdf(f,v)} update={(id,patch)=>setForms(forms=>forms.map(f=>f.id===id?{...f,...patch}:f),'Edit form field')} add={addFormField} remove={id=>setForms(forms=>forms.filter(f=>f.id!==id),'Delete form field')}/>{!page.source&&!page.file&&<div className="tip-card"><Sparkles size={16}/><p>Your tools, one shortcut away.<br/><button onClick={()=>{setPalette(true);setQuery('');}}>Open command palette <kbd>Ctrl K</kbd></button></p></div>}</>}</div>
    <div className="layer-retouch-actions"><button disabled={!selected} onClick={openWarp}>Warp</button><button disabled={!selected} onClick={openPerspective}>Perspective</button><button disabled={!selected} onClick={mergeDown}>Merge Down</button>{selected&&<label>Opacity<input aria-label="Layer opacity" type="range" min={0} max={100} value={Math.round(selected.opacity*100)} onChange={e=>updateObject({opacity:Number(e.target.value)/100})}/><span>{Math.round(selected.opacity*100)}%</span></label>}</div><div className="layers-header"><span className="panel-tabs" role="tablist"><button role="tab" aria-selected={sidePanel==='layers'} onClick={()=>setSidePanel('layers')}><Layers size={14}/>Layers <b>{layers.length+(page.source?1:0)}</b></button><button role="tab" aria-selected={sidePanel==='history'} onClick={()=>setSidePanel('history')}><HistoryIcon size={13}/>History</button></span><div><IconButton icon={ArrowUp} label="Bring layer forward" onClick={()=>moveLayer('up')} disabled={!selected}/><IconButton icon={ArrowDown} label="Send layer backward" onClick={()=>moveLayer('down')} disabled={!selected}/><IconButton icon={Plus} label="Add text layer" onClick={addText}/></div></div>{sidePanel==='history'?<HistoryPanel past={historyLabels.current.past} future={[...historyLabels.current.future].reverse()} onJump={jumpHistory}/>:<div className="layers-list">{layers.map(o=><div className={`layer-row ${selected===o || (selected instanceof ActiveSelection && selected.contains(o))?'selected':''}`} key={o.id} onContextMenu={e=>{e.preventDefault();openLayerMenu(o,e.clientX,e.clientY);}} onClick={()=>{canvas.current?.setActiveObject(o);canvas.current?.requestRenderAll();syncSelection();setTool('select');}}><button title={o.visible?'Hide layer':'Show layer'} aria-label={`${o.visible?'Hide':'Show'} ${o.name}`} onClick={e=>{e.stopPropagation();o.set({visible:!o.visible});canvas.current?.requestRenderAll();saveCanvas();}}>{o.visible?<Eye size={13}/>:<EyeOff size={13}/>}</button><span className="layer-type">{o instanceof Textbox?<Type size={13}/>:o instanceof FabricImage?<FileImage size={13}/>:<Square size={12}/>}</span><span className="layer-name">{o.name || o.type}</span><button aria-label={`${o.lockMovementX?'Unlock':'Lock'} ${o.name}`} title={o.lockMovementX?'Unlock layer':'Lock layer'} onClick={e=>{e.stopPropagation();toggleLock(o);}}>{o.lockMovementX?<LockKeyhole size={12}/>:<UnlockKeyhole size={12}/>}</button></div>)}{page.source&&<div className="layer-row background-layer"><Eye size={13}/><FileText size={13}/><span>Original PDF</span><button aria-label="Unlock Original PDF" title="Convert this page to an image layer for Marquee, Lasso and retouching. Original text and links become pixels; Undo restores the PDF." disabled={!!busy} onClick={()=>void unlockOriginalPdf()}><LockKeyhole size={12}/></button></div>}{!layers.length&&!page.source&&<div className="layers-empty">Add text, images, or shapes.<br/>Your layers will appear here.</div>}</div>}<div className="layer-footer"><span>{selected?'Layer selected':'No layer selected'}</span><IconButton icon={Trash2} label="Delete selected layer" onClick={removeSelected} disabled={!selected}/></div></aside></main>
    {layerMenu&&selected&&<><div className="layer-menu-dismiss" onClick={()=>setLayerMenu(null)} onContextMenu={e=>{e.preventDefault();setLayerMenu(null);}}/><div className="page-context-menu text-context-menu" role="menu" aria-label={selectedText?'Text box actions':'Layer actions'} style={{left:layerMenu.x,top:layerMenu.y,width:248,maxHeight:'min(540px, calc(100vh - 16px))',overflowY:'auto'}} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setLayerMenu(null);}if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();e.stopPropagation();const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));const current=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(current+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();}}}>
      <strong>{selectedText?'Text box':'Layer'} actions</strong>
      {selectedText&&<>
        <button role="menuitem" disabled={!!selected.lockMovementX} autoFocus onClick={()=>{setLayerMenu(null);(selected as Textbox).enterEditing();(selected as Textbox).selectAll();canvas.current?.requestRenderAll();}}>Edit text</button>
        {['Font family','Font size','Object fill','Text softness'].map(label=><button key={label} role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{setLayerMenu(null);focusSetting(label);}}>{label==='Object fill'?'Text color':label}</button>)}
        <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{updateObject({textBackgroundColor:''});setLayerMenu(null);}}>Transparent text background</button><button role="menuitem" onClick={()=>{setLayerMenu(null);void exportTransparentPng(true);}}>Export text as transparent PNG</button><button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{updateObject({textSoftness:.35,objectCaching:false});setLayerMenu(null);}}>Slightly soft</button>
        <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{updateObject({textSoftness:0,objectCaching:false});setLayerMenu(null);}}>Crisp text</button>
        <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{updateObject({fontWeight:selected.fontWeight==='bold'?'normal':'bold'});setLayerMenu(null);}}>Toggle bold</button>
        <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{updateObject({fontStyle:selected.fontStyle==='italic'?'normal':'italic'});setLayerMenu(null);}}>Toggle italic</button>
        <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{updateObject({underline:!selected.underline});setLayerMenu(null);}}>Toggle underline</button>
      </>}
      <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{duplicate();setLayerMenu(null);}}>Duplicate · Ctrl D</button>
      <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{moveLayer('up');setLayerMenu(null);}}>Bring forward</button>
      <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{moveLayer('down');setLayerMenu(null);}}>Send backward</button>
      <button role="menuitem" onClick={()=>{toggleLock(selected);setLayerMenu(null);}}>{selected.lockMovementX?'Unlock':'Lock'} layer</button>
      {<><button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{mergeDown();setLayerMenu(null);}}>Merge Down · Ctrl E</button><button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{openWarp();setLayerMenu(null);}}>Transform · Warp</button><button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{setTool('eraser');setLayerMenu(null);}}>Soft eraser</button></>}
      <button role="menuitem" disabled={!!selected.lockMovementX} onClick={()=>{removeSelected();setLayerMenu(null);}}>Delete</button><button role="menuitem" onClick={()=>setLayerMenu(null)}>Close</button>
    </div></>}

    {pageMenu&&<PageMenu position={pageMenu} count={project.pages.length} index={project.pages.findIndex(p=>p.id===pageMenu.id)} close={()=>setPageMenu(null)} run={action=>pageAction(action,pageMenu.id)}/>}
    <footer className="statusbar"><span><ShieldCheck size={12}/>In your browser · Files stay on this computer</span><div><button aria-pressed={leftOpen} title={leftOpen?'Hide the page strip':'Show the page strip'} onClick={()=>{setLeftOpen(v=>!v);setMobilePanel(null);}}><Layers size={12}/>Pages · {project.pages.length}</button><button onClick={()=>duplicatePage()}><Copy size={12}/>Duplicate page</button><button disabled={project.pages.length===1} onClick={()=>deletePage()}><Trash2 size={12}/>Delete page</button><span className="status-engine"><span className={health.ok?'online':'offline'}/>{health.ok?'Browser engine ready':'Loading PDF engine…'}</span></div></footer>
    </div>
    {view==='pdf'&&pdfHome&&<PdfWorkspace tools={pdfTools} name={project.name} pages={project.pages.length} intent={entryTool} website={HOSTED_BUILD} onOpen={()=>openFiles()} onEdit={()=>{setEntryTool(undefined);setPdfHome(false);}} onRun={tool=>{setMeasurementTool(tool.title==='Merge documents'?'merge':tool.title==='Compress PDF'?'compress':tool.title==='Split & extract'?'split':'other');setEntryTool(undefined);setPdfHome(false);tool.run();}}/>}
    {view==='documents'&&<Documents notify={notify} ocrEngine={aiReady?ocr.engine:'tesseract'} onFillForm={()=>{selectWorkspace('pdf');setPdfHome(false);openFiles();}}/>}
    {toast&&<div className="toast" role="status"><Check size={16}/>{toast.text}{toast.action&&<button className="secondary" onClick={()=>{toast.action!.run();setToast(null);}}>{toast.action.label}</button>}</div>}
    {importNotice&&<ModalShell title="PSD import details" close={()=>setImportNotice('')}><p className="notice">{importNotice}</p><div className="dialog-actions"><button className="primary" onClick={()=>setImportNotice('')}>Continue editing</button></div></ModalShell>}
    {passwordPrompt&&<ModalShell title="Unlock PDF" close={()=>passwordPrompt.resolve(null)}><PasswordForm key={String(passwordPrompt.incorrect)} name={passwordPrompt.name} incorrect={passwordPrompt.incorrect} onSubmit={passwordPrompt.resolve}/></ModalShell>}
    {(busy||initializing)&&!passwordPrompt&&<div className="busy-overlay" role="status"><span className="spinner"/><span>{busy||'Restoring workspace…'}</span></div>}
    {draggingFile&&<div className="drop-overlay" onDragLeave={()=>setDraggingFile(false)}><FolderOpen size={40}/><h2>Drop files into your workspace</h2><p>{HOSTED_BUILD?'PDFs, images, text, or a .bide project':'PDFs, images, Office documents, or a .bide project'}</p></div>}
    {(modal==='watermark'||modal==='numbers')&&<ModalShell title={modal==='watermark'?'Add watermarks':'Add page numbers'} close={()=>setModal(null)}><StampForm kind={modal} onApply={applyStamp}/></ModalShell>}
    {modal==='crop'&&<ModalShell title="Crop page" close={()=>setModal(null)}><CropForm width={page.width} height={page.height} onApply={crop=>runExport({format:'pdf',range:String(project.pages.findIndex(p=>p.id===pageId)+1),crop,reimport:true})}/></ModalShell>}
    {modal==='signature'&&<ModalShell title="Your signature, your way" close={()=>{signaturePlacement.current=null;setPlacingSignature(false);setModal(null);}}><Signature placing={placingSignature} onAdd={(value,drawn,inkColor,ink)=>void placeSignature(value,drawn,inkColor,ink)}/></ModalShell>}
    {modal==='new'&&<ModalShell title="Start with a blank canvas" close={()=>setModal(null)}><p className="muted">Create a document, a design, or something in between. Your previous workspace remains available with Undo.</p><label className="stacked-label">Document name<input value={newName} onChange={e=>setNewName(e.target.value)}/></label><div className="preset-grid">{[{name:'A4 document',w:595,h:842,detail:'210 × 297 mm'},{name:'US Letter',w:612,h:792,detail:'8.5 × 11 in'},{name:'Square canvas',w:1080,h:1080,detail:'1080 × 1080'},{name:'Presentation',w:1280,h:720,detail:'16:9 landscape'}].map(p=><button className={newWidth===p.w&&newHeight===p.h?'active':''} key={p.name} onClick={()=>{setNewWidth(p.w);setNewHeight(p.h);}}><FileText size={22}/><strong>{p.name}</strong><span>{p.detail}</span></button>)}</div><div className="field-grid"><Field label="Width" value={newWidth} min={50} max={5000} onChange={setNewWidth}/><Field label="Height" value={newHeight} min={50} max={5000} onChange={setNewHeight}/></div><p className="fine-print">PDF dimensions use points (72 points = 1 inch).</p><div className="dialog-actions"><button className="secondary" onClick={()=>setModal(null)}>Cancel</button><button className="primary" onClick={()=>{const p=blankPage(newWidth,newHeight);p.name='Page 1';commit({version:1,name:newName||'Untitled',pages:[p],sources:{}},true);setPageId(p.id);setModal(null);}}>Create document<ArrowUpRight size={15}/></button></div></ModalShell>}
    {modal==='readtext'&&<SelectedTextDialog result={selectedTextRead} close={closeSelectedText} retry={()=>void readSelectionText()}/>}
    {textEdit&&<EditTextDialog region={textEdit} initial={textDraft} pending={!!busy} loading={loading.current} close={()=>{if(!busy)setTextEdit(null);}} apply={text=>editRegionText(textEdit,text)} asTextbox={textEdit.kind==='pdf'?text=>{void editDetectedText(textEdit,{text,allowNewFont:true});}:undefined} refusal={textEditRefusal} useFont={textEdit.kind==='ocr'?text=>void editRegionInFont(textEdit,text):undefined} useAi={aiLettersServer()?{host:serverHost(aiLettersServer()!),run:text=>void editRegionWithAi(textEdit,text)}:aiHere?{size:aiHere,run:text=>void editRegionWithAi(textEdit,text)}:undefined}/>}
    {colorRange&&<ColorRangeDialog initial={color} preview={previewColorRange} apply={()=>{setColorRange(null);setTool(t=>['marquee','lasso','wand','object'].includes(t)?t:'wand');}} close={()=>{setRegion(colorRange.before);setColorRange(null);}}/>}
    {modal==='imagesize'&&<ImageSizeDialog width={page.width} height={page.height} close={()=>setModal(null)} apply={resizeImage}/>}
    {modal==='canvassize'&&<CanvasSizeDialog width={page.width} height={page.height} close={()=>setModal(null)} apply={resizeCanvas}/>}
    {redactOpen&&<RedactDialog regions={textRegions} close={()=>setRedactOpen(false)} apply={hits=>void redactHits(hits)}/>}
    {proofOpen&&<ProofreadDialog regions={textRegions} close={()=>setProofOpen(false)} apply={(region,text)=>replaceOcrRegions([{region,text}],{letters:true,done:lettersNote})} edit={r=>{setProofOpen(false);if(ocr.editMode==='letters')openTextEdit(r);else void editDetectedText(r);}}/>}
    {findOpen&&<FindReplaceDialog regions={textRegions} close={()=>setFindOpen(false)} apply={findAndReplace}/>}
    {modal==='export'&&<ModalShell title="Export document" close={()=>setModal(null)}><p className="muted">Export your work with the settings that fit.</p><label className="stacked-label">Format<select value={format} onChange={e=>setFormat(e.target.value)}>{(()=>{const p=imagePage(project.pages);return p&&<option value="image">{`Same as the original · ${imageFormats[p.file!.type].label} ${p.file!.width} × ${p.file!.height}`}</option>;})()}<option value="pdf">PDF document</option><option value="psd">Photoshop PSD · current design page</option>{zipFormats.map(f=><option key={f} value={f}>{zipFormatLabel(f,project.pages.length,range)}</option>)}<option value="txt">Plain text · TXT</option><option value="docx">Editable text · Word DOCX</option></select></label>{format!=='psd'&&format!=='image'&&<label className="stacked-label">Pages<input placeholder={`All ${project.pages.length} pages (or 1-3, 5)`} value={range} onChange={e=>setRange(e.target.value)}/></label>}{['pdf','split'].includes(format)&&<label className="stacked-label">Compression<select value={compression} onChange={e=>setCompression(e.target.value)}><option value="lossless">Original quality · lossless optimization</option><option value="balanced">Balanced · optimize large images</option><option value="small">Smaller file · reduce image quality</option></select></label>}{['png','jpg'].includes(format)&&<label className="stacked-label">Resolution<select value={dpi} onChange={e=>setDpi(Number(e.target.value))}><option value={72}>72 DPI · screen</option><option value={144}>144 DPI · standard</option><option value={300}>300 DPI · high resolution</option></select></label>}{format==='psd'&&<p className="notice">Exports the current design page as named raster layers, with opacity, visibility and blend modes. Supported groups retain their hierarchy. Text, vectors and masks are rasterized within each layer. Pages containing adjustment layers or eraser strokes export as one merged layer to preserve appearance. Use Unlock Original PDF in Layers to convert a PDF page into an editable image first.</p>}{['pdf','split','txt','docx'].includes(format)&&<label className="check-label" title="Reads the text in scanned pages and pictures (OCR, on this device) and adds it as an invisible layer, so the PDF can be searched, copied and read aloud. Reads the current visible page; native text is kept searchable without duplicate OCR words."><input type="checkbox" aria-label="Make text searchable" checked={searchable} onChange={e=>setSearchable(e.target.checked)}/>Make text searchable (OCR)</label>}{format==='pdf'&&<><label className="check-label" title="Export form fields as fields people can still fill in. Off: their values are drawn into the page."><input type="checkbox" aria-label="Keep form fields fillable" checked={keepForms} onChange={e=>setKeepForms(e.target.checked)}/>Keep form fields fillable</label><label className="check-label"><input type="checkbox" checked={protect} onChange={e=>setProtect(e.target.checked)}/>Require a password to open the exported PDF</label>{protect&&<><label className="stacked-label">PDF password<input type="password" autoComplete="new-password" value={exportPassword} onChange={e=>setExportPassword(e.target.value)}/></label><label className="stacked-label">Confirm PDF password<input type="password" autoComplete="new-password" value={passwordConfirmation} onChange={e=>setPasswordConfirmation(e.target.value)}/></label><p className="fine-print">AES-256 encryption applies to the exported PDF. Workspace autosaves and .bide projects stay unencrypted.</p></>}</>}{format==='docx'&&<p className="notice">Extracts text in reading order. Page breaks are retained; complex layouts and images are not reconstructed. Scans require OCR before text can be extracted.</p>}{format==='pdf'&&<div className="export-note"><ShieldCheck size={18}/><span>Normal layers keep text and vectors. Blend effects and adjustments rasterize design pages; form fields follow the fillable option above.<br/><small>Save a .bide project to keep added layers editable.</small></span></div>}<div className="dialog-actions"><button className="secondary" onClick={saveProject}><Save size={14}/>Save project</button><button className="primary" onClick={()=>runExport()} disabled={!health.ok||(format==='psd'&&!!page.source)||(format==='pdf'&&protect&&(!exportPassword||exportPassword!==passwordConfirmation))}><Download size={15}/>Export {format==='split'?'pages':format==='image'?imageFormats[imagePage(project.pages)?.file?.type??'']?.label??'image':format.toUpperCase()}</button></div></ModalShell>}
    {modal==='shortcuts'&&<ModalShell title="Stay in your flow" close={()=>setModal(null)}><p className="muted">A few shortcuts that make a big difference.</p><div className="shortcut-list">{[['Command palette','Ctrl K'],['Open document','Ctrl O'],['Save editable project','Ctrl S'],['Export','Ctrl Shift E'],['Undo / Redo','Ctrl Z / Ctrl Shift Z'],['Duplicate selection','Ctrl D'],['Group / Ungroup','Ctrl G / Ctrl Shift G'],['Select / Text / Rectangle','V / T / R'],['Ellipse / Line / Brush','O / U / B'],['Pan workspace','Hold Space'],['Fit page / Actual size','Ctrl 0 / Ctrl 1'],['Zoom tool','Z'],['Zoom out with Zoom tool','Alt + click'],['Smooth zoom','Drag right / left with Z tool'],['Zoom in / out','Ctrl + / Ctrl -'],['Zoom at pointer','Ctrl or Alt + wheel'],['Freehand highlighter','H'],['Soft eraser (selected layer)','E'],['Rectangle / lasso selection','M / L'],['Copy / Paste area','Ctrl C / Ctrl V'],['Clone / Healing brush','S / J'],['Sample background','Alt + click'],['Merge Down','Ctrl E'],['Brush / eraser size','[ / ]'],['Nudge / Larger nudge','Arrows / Shift + Arrows'],['Delete selection','Delete']].map(([name,key])=><div key={name}><span>{name}</span><kbd>{key}</kbd></div>)}</div></ModalShell>}
    {warp&&<ModalShell title={warp.mode==='perspective'?'Perspective':'Warp layer'} wide close={()=>setWarp(null)}>{warp.mode==='perspective'?<PerspectiveEditor source={warp.source} onApply={applyWarp}/>:<WarpEditor source={warp.source} onApply={source=>applyWarp(source)}/>}</ModalShell>}
    {palette&&<ModalShell title="What would you like to do?" close={()=>setPalette(false)} focusField={typingFirst()}><div className="palette-search"><Search size={20}/><input aria-label="Search commands" placeholder="Try photoshop, PDF, invoice, font, page or export…" value={query} onChange={e=>{setQuery(e.target.value);setCommandIndex(0);}} autoFocus={typingFirst()} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setCommandIndex(i=>Math.min(Math.max(0,filteredActions.length-1),i+1));}if(e.key==='ArrowUp'){e.preventDefault();setCommandIndex(i=>Math.max(0,i-1));}if(e.key==='Enter'){e.preventDefault();runCommand(filteredActions[commandIndex]);}}}/><kbd>Esc</kbd></div><div className="palette-count" role="status">{filteredActions.length} commands · {view==='documents'?'Documents':'Document editor'}</div><div className="command-list">{filteredActions.map((a,i)=><button key={a.label} className={i===commandIndex?'active':''} onMouseEnter={()=>setCommandIndex(i)} aria-disabled={!!a.disabled} onClick={()=>runCommand(a)}><a.icon size={17}/><span><strong>{a.label}</strong><small>{a.disabled||a.category}</small></span><kbd>{a.hint}</kbd></button>)}{!filteredActions.length&&<p className="muted">No matching commands. Try “invoice”, “text”, “page”, or “export”.</p>}</div><div className="palette-footer"><span>↑ ↓ Navigate</span><span>↵ Select</span></div></ModalShell>}
    {error&&<ModalShell title="Something needs your attention" close={()=>setError('')}><p className="error-message">{error}</p><div className="dialog-actions"><button className="primary" onClick={()=>setError('')}>Got it</button></div></ModalShell>}
  </div>;
}

// Command labels remain stable internally for keyboard shortcuts and search.
function commandLabel(label:string){
  if(!HOSTED_BUILD)return label;
  if(label==='Open PDF, image or Office file')return 'Open PDF, image or text file';
  if(label==='Convert Office or images to PDF')return 'Convert images or text to PDF';
  return label;
}
