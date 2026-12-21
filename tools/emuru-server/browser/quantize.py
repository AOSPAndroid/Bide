"""Weights to 8 or 4 bits (MatMulNBits, block 32, fp32 compute) after export_onnx.py.
  python quantize.py <export dir> <out dir> <bits>
The exporter leaves weights as Constant nodes: they are made initializers first."""
import os,sys,shutil,onnx
from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer,DefaultWeightOnlyQuantConfig
src,dst,bits=sys.argv[1],sys.argv[2],int(sys.argv[3]);os.makedirs(dst,exist_ok=True)
def lift(m):
    keep=[]
    for n in m.graph.node:
        if n.op_type=='Constant' and len(n.attribute)==1 and n.attribute[0].name=='value' and len(n.attribute[0].t.dims)>=2:
            t=n.attribute[0].t;t.name=n.output[0];m.graph.initializer.append(t)
        else:keep.append(n)
    del m.graph.node[:];m.graph.node.extend(keep);return m
for n in ['vae_encoder','vae_decoder','text_encoder','cross_kv','decoder_step']:
    p=f'{src}/{n}/{n}.onnx' if os.path.isdir(f'{src}/{n}') else f'{src}/{n}.onnx'
    m=lift(onnx.load(p,load_external_data=True))
    if not n.startswith('vae') and bits<32:
        q=MatMulNBitsQuantizer(m,algo_config=DefaultWeightOnlyQuantConfig(block_size=32,is_symmetric=True,bits=bits));q.process();m=q.model.model
    out=f'{dst}/{n}.onnx.data'
    if os.path.exists(out):os.remove(out)  # onnx appends to an existing data file
    onnx.save_model(m,f'{dst}/{n}.onnx',save_as_external_data=True,all_tensors_to_one_file=True,location=f'{n}.onnx.data',size_threshold=1024)
    print(n,round(os.path.getsize(out)/1e6),'MB',flush=True)
shutil.copy(f'{src}/small.json',dst)
