"""Export Emuru in parts for ONNX Runtime (browser): VAE encoder, T5 encoder,
cross-attention K/V, decoder step (self-attention cache), VAE decoder, plus the
small vae_to_t5 / sos / padding weights as JSON."""
import sys,json,torch
sys.path.insert(0,sys.argv[1]);OUT=sys.argv[2]
from common import load
m=load().eval();m.requires_grad_(False);T5=m.T5;cfg=T5.config
L,H,D=cfg.num_decoder_layers,cfg.num_heads,cfg.d_kv
print('layers',L,'heads',H,'d_kv',D,'d_model',cfg.d_model,flush=True)

class VaeEnc(torch.nn.Module):
    def forward(self,x):return m.query_rearrange(m.vae.encode(x).latent_dist.mean)
class TextEnc(torch.nn.Module):
    def forward(self,ids):return T5.encoder(input_ids=ids).last_hidden_state
class CrossKV(torch.nn.Module):
    def forward(self,enc):
        out=[]
        for blk in T5.decoder.block:
            a=blk.layer[1].EncDecAttention
            k=a.k(enc).view(1,-1,H,D).transpose(1,2);v=a.v(enc).view(1,-1,H,D).transpose(1,2);out+=[k,v]
        return tuple(out)
class Step(torch.nn.Module):
    def forward(self,embeds,enc,*kv):
        # kv: L x (self_k, self_v) then L x (cross_k, cross_v)
        past=tuple((kv[2*i],kv[2*i+1],kv[2*L+2*i],kv[2*L+2*i+1]) for i in range(L))
        o=T5(encoder_outputs=(enc,),decoder_inputs_embeds=embeds,past_key_values=past,use_cache=True)
        pres=[]
        for p in o.past_key_values:pres+=[p[0],p[1]]
        return (m.t5_to_vae(o.logits[:,-1:]),*pres)
class VaeDec(torch.nn.Module):
    def forward(self,z):return torch.clamp(m.vae.decode(m.z_rearrange(z)).sample,-1,1)

import os
def mk(n):
    os.makedirs(f'{OUT}/{n}',exist_ok=True);return f'{OUT}/{n}/{n}.onnx'
W=320;x=torch.zeros(1,3,64,W);ids=torch.ones(1,30,dtype=torch.long)
with torch.no_grad():
    torch.onnx.export(VaeEnc(),(x,),mk('vae_encoder'),input_names=['image'],output_names=['latents'],dynamic_axes={'image':{3:'w'},'latents':{1:'n'}},opset_version=17,dynamo=False,external_data=True);print('vae_encoder',flush=True)
    torch.onnx.export(VaeDec(),(torch.zeros(1,50,8),),mk('vae_decoder'),input_names=['latents'],output_names=['image'],dynamic_axes={'latents':{1:'n'},'image':{3:'w'}},opset_version=17,dynamo=False,external_data=True);print('vae_decoder',flush=True)
    torch.onnx.export(TextEnc(),(ids,),mk('text_encoder'),input_names=['input_ids'],output_names=['hidden'],dynamic_axes={'input_ids':{1:'t'},'hidden':{1:'t'}},opset_version=17,dynamo=False,external_data=True);print('text_encoder',flush=True)
    enc=T5.encoder(input_ids=ids).last_hidden_state
    torch.onnx.export(CrossKV(),(enc,),mk('cross_kv'),input_names=['hidden'],output_names=[f'cross_{j}_{i}' for i in range(L) for j in 'kv'],dynamic_axes={'hidden':{1:'t'},**{f'cross_{j}_{i}':{2:'t'} for i in range(L) for j in 'kv'}},opset_version=17,dynamo=False,external_data=True);print('cross_kv',flush=True)
    ckv=CrossKV()(enc);skv=[torch.zeros(1,H,3,D) for _ in range(2*L)]
    names_self=[f'self_{j}_{i}' for i in range(L) for j in 'kv'];names_cross=[f'cross_{j}_{i}' for i in range(L) for j in 'kv']
    dyn={'embeds':{1:'n'},'hidden':{1:'t'},**{n:{2:'p'} for n in names_self},**{n:{2:'t'} for n in names_cross},**{f'present_{j}_{i}':{2:'q'} for i in range(L) for j in 'kv'}}
    torch.onnx.export(Step(),(torch.zeros(1,2,cfg.d_model),enc,*skv,*ckv),mk('decoder_step'),input_names=['embeds','hidden',*names_self,*names_cross],output_names=['latent',*[f'present_{j}_{i}' for i in range(L) for j in 'kv']],dynamic_axes=dyn,opset_version=17,dynamo=False,external_data=True);print('decoder_step',flush=True)
json.dump({'vae_to_t5_w':m.vae_to_t5.weight.tolist(),'vae_to_t5_b':m.vae_to_t5.bias.tolist(),'sos':m.sos.weight[0].tolist(),'pad':m.padding_token[0].tolist(),'threshold':float(m.padding_token_threshold),'layers':L,'heads':H,'d_kv':D},open(f'{OUT}/small.json','w'))
print('done')
