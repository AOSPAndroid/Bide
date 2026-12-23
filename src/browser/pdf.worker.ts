import {HOSTED_BUILD} from '../build-flags';
// Install the message handler immediately; the WASM module uses top-level await.
const engineReady=import('./pdf-core');
let queue=Promise.resolve();
self.onmessage=(event:MessageEvent)=>{
  const {id,method,args}=event.data;
  queue=queue.then(async()=>{
    try {
      const engine=await engineReady;
      let result:unknown;
      switch(method){
        case 'health':result={ok:true,office:!HOSTED_BUILD&&globalThis.isSecureContext&&globalThis.crossOriginIsolated};break;
        case 'import':result=await engine.importBytes(args.bytes,args.name,args.password);break;
        case 'restore':result=await engine.restore(args);break;
        case 'render':result=engine.render(args.source,args.index,args.scale,args.format);break;
        case 'renderArea':result=engine.renderArea(args.source,args.index,args.area,args.scale,args.coordinateSize);break;
        case 'scanScale':result=engine.scanScale(args.source,args.index);break;
        case 'detectText':result=engine.detectPdfText(args.source,args.index);break;
        case 'removeText':result=await engine.removePdfText(args.source,args.index,args.regionId);break;
        case 'replaceText':result=await engine.replacePdfText(args.source,args.index,args.regionId,args.text,args.donors,args.limit);break;
        case 'findText':result=engine.findPdfText(args.source,args.index,args.needles);break;
        case 'redact':result=await engine.redactPdf(args.source,args.index,args.rects);break;
        case 'sanitize':result=await engine.sanitizePdf(args.source,args.indexes);break;
        case 'formFields':result=engine.pdfFormFields(args.source,args.index);break;
        case 'fillField':result=await engine.fillPdfField(args.source,args.index,args.widget,args.value);break;
        case 'fontSupports':result=engine.fontSupportsText(args.data,args.text);break;
        case 'export':result=await engine.exportDocument(args);break;
        default:throw new Error('Unknown document operation.');
      }
      // Drawn pages are handed over, not copied.
      const pixels=method==='render'?(result instanceof Uint8Array?result:(result as {data:Uint8ClampedArray}).data).buffer as ArrayBuffer:undefined;
      self.postMessage({id,result},{transfer:pixels?[pixels]:[]});
    }catch(e){void engineReady.then(engine=>engine.closeReading(),()=>{});self.postMessage({id,error:e instanceof Error?e.message:String(e)});}
  });
};
