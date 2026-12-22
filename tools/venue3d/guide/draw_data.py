"""guide-draw.webp: what the loading picture draws with, in exactly the frame of guide-top-2200.webp. R = distance to the coast,
G = depth (below 128) or height (above), B = how far along the coastline the nearest shore is (0..1). Plus the shore as a path."""
import json,re,numpy as np
from PIL import Image,ImageDraw
from scipy import ndimage as N
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
V='D:/bts-venue3d-sculta/autumn-training-series/venues/weymouth/'; D=V+'3d/'; m=json.load(open(D+'meta.json')); W,H=1100,500; S=2
P=np.array([[a,b,c,d] for a,b,c,d,_ in json.load(open('hom.json'))]); keep=np.ones(len(P),bool)
for _ in range(4):
    A=[];
    for x,y,u,v in P[keep]*[1/1e4,1/1e4,1/1000,1/1000]: A+= [[x,y,1,0,0,0,-u*x,-u*y,-u],[0,0,0,x,y,1,-v*x,-v*y,-v]]
    M=np.linalg.svd(np.array(A))[2][-1].reshape(3,3); q=np.c_[P[:,:2]/1e4,np.ones(len(P))]@M.T; e=np.hypot(*(q[:,:2]/q[:,2:]*1000-P[:,2:]).T); keep=e<=np.percentile(e,70)
print('fit px',e[keep].max(),e.max())
yy,xx=np.mgrid[0:H*S,0:W*S]; g=np.stack([(xx+.5)*2200/W/S/1000,(yy+.5)*1000/H/S/1000,np.ones_like(xx,float)],-1)@np.linalg.inv(M).T; X=g[...,0]/g[...,2]*1e4; Y=g[...,1]/g[...,2]*1e4
def rd(f): a=np.asarray(Image.open(D+f).convert('RGB')).astype(float); return (a[...,0]*256+a[...,1])/250-60,a[...,2]-128
b=m['box'];w=m['edge']['wbox'];EA=m['edge']['A']
wr=lambda v,a0,a1:np.where(v<a0,a0-EA*np.log1p(np.maximum(a0-v,0)/EA),np.where(v>a1,a1+EA*np.log1p(np.maximum(v-a1,0)/EA),v))
def samp(A,u,v): return N.map_coordinates(A,[v*A.shape[0]-.5,u*A.shape[1]-.5],order=1,mode='nearest')
h1,s1=rd('height.png'); h2,s2=rd('ring-height.png'); inb=(X>b[0])&(X<b[2])&(Y>b[1])&(Y<b[3])
u,v=(X-b[0])/(b[2]-b[0]),(Y-b[1])/(b[3]-b[1]); U,Q=(wr(X,b[0],b[2])-w[0])/(w[2]-w[0]),(wr(Y,b[1],b[3])-w[1])/(w[3]-w[1])
h=np.where(inb,samp(h1,u,v),samp(h2,U,Q)); land=np.where(inb,samp(s1,u,v),samp(s2,U,Q))>0
px=lambda x,y:tuple((lambda q:(q[0]/q[2]*W*S/2.2,q[1]/q[2]*H*S))(M@[x/1e4,y/1e4,1]))
im=Image.fromarray((land*255).astype('uint8')); dr=ImageDraw.Draw(im)
for k in m['walls']: dr.line([px(*p) for p in k],fill=255,width=3)
land=np.asarray(im)>0; lab,n=N.label(land); sz=N.sum(land,lab,range(n+1)); land&=sz[lab]>60; sea=~land; lab,n=N.label(sea); sz=N.sum(sea,lab,range(n+1)); land|=(sea&(sz[lab]<150))
sd=N.distance_transform_edt(land)-N.distance_transform_edt(~land)                       # in px of the double-size raster
band=(np.abs(sd)<1.6); lab,n=N.label(band,np.ones((3,3))); big=np.argmax(N.sum(band,lab,range(n+1))*(np.arange(n+1)>0)); main=lab==big
idx=-np.ones(main.shape,int); ys,xs=np.nonzero(main); idx[ys,xs]=np.arange(len(ys)); I,J,C=[],[],[]
for dy,dx in((0,1),(1,0),(1,1),(1,-1)):
    y2,x2=ys+dy,xs+dx; ok=(y2<H*S)&(x2<W*S)&(x2>=0); t=np.full(len(ys),-1); t[ok]=idx[y2[ok],x2[ok]]; k=t>=0; I.append(np.nonzero(k)[0]);J.append(t[k]);C.append(np.full(k.sum(),np.hypot(dx,dy)))
G=coo_matrix((np.concatenate(C),(np.concatenate(I),np.concatenate(J))),shape=(len(ys),)*2)
s0=np.argmin(xs); d0=dijkstra(G,False,indices=s0); s1_=np.nanargmax(np.where(np.isfinite(d0),d0,-1)); d,pr=dijkstra(G,False,indices=s1_,return_predecessors=True); en=np.argmax(np.where(np.isfinite(d),d,-1))
print('main band',len(ys),'path',d.max(),(xs[s1_],ys[s1_]),'->',(xs[en],ys[en]))
path=[];k=en
while k>=0: path.append((xs[k],ys[k])); k=pr[k]
path=np.array(path[::-1],float); order=np.zeros(main.shape); order[ys,xs]=d/d.max(); ii=N.distance_transform_edt(~main,return_distances=False,return_indices=True); order=order[ii[0],ii[1]]
# the boat's route (map units: x 0..2.2, y 0..1), at sea all the way: Chesil, round Portland Bill, past the breakwaters, along Weymouth Bay
from scipy.interpolate import splprep,splev
RT=np.array([(2.25,.235),(2.0,.325),(1.75,.40),(1.5,.418),(1.25,.408),(1.135,.385),(1.075,.31),(1.03,.255),(.985,.26),(.968,.33),(.972,.42),(1.015,.495),(1.065,.555),(1.13,.56),(1.17,.585),(1.17,.63),(1.13,.675),(1.06,.705),(.98,.735),(.82,.825),(.72,.895),(.6,.955),(.48,.995)])
tk,_=splprep(RT.T,s=0,k=3); f_=np.array(splev(np.linspace(0,1,2000),tk)).T; al=np.r_[0,np.cumsum(np.hypot(*np.diff(f_,axis=0).T))]; rt=np.array([np.interp(np.linspace(0,al[-1],150),al,f_[:,k]) for k in(0,1)]).T
cl=[sd[min(int(y*1000),999),min(int(x*1000),2199)] for x,y in rt if x<2.2]; print('route length',al[-1],'least water under it (map units)',-max(cl)/1000)
# B = when a front that runs along the route and spreads out from it gets here
yy2,xx2=np.mgrid[0:H*S:4,0:W*S:4]; T=np.full(yy2.shape,1e9)
for (cx_,cy_),l in zip(rt*1000,np.linspace(0,al[-1]*1000,150)): T=np.minimum(T,l*.35+np.hypot(xx2-cx_,yy2-cy_))
TM=T.max(); order=N.map_coordinates(T/TM,[yy/4,xx/4],order=1,mode='nearest'); json.dump({'p':[[round(float(a)/2.2,4),round(float(b_),4)] for a,b_ in rt],'len':float(al[-1]),'max':float(TM/1000)},open('path.json','w'))
dn=lambda A:A.reshape(H,S,W,S).mean((1,3))
R=128+np.sign(dn(sd))*127*np.minimum(1,np.abs(dn(sd))/S/450)**.6; hh=N.gaussian_filter(np.where(land,np.maximum(h,1),np.minimum(h,-.3)),1.2); hh=dn(hh); g_=np.where(dn(land*1.)>.5,130+125*np.clip(hh/180,0,1)**.7,126-126*np.clip(-hh/45,0,1)**.8)
A=np.stack([R,g_,dn(order)*255],-1); Image.fromarray(np.clip(np.round(A),0,255).astype('uint8')).save(D+'guide-draw.webp',lossless=True,quality=100,method=6)
import os; print(os.path.getsize(D+'guide-draw.webp')//1024,'KB', hh.min(),hh.max())
t=Image.open(D+'guide-top-2200.webp').convert('RGB').resize((1100,500)); o=np.asarray(t).copy(); o[np.abs(dn(sd))<1.2]=[255,0,80]; Z=np.vstack([o,A.astype('uint8')])
