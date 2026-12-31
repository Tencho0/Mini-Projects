"""Hand-drawn marker strokes as SVG paths. Deterministic: same scene, same line."""
import math,random
R=random.Random(7)
def cat(P,n=10):
    P=[P[0]]+P+[P[-1]];o=[]
    for i in range(1,len(P)-2):
        a,b,c,d=P[i-1:i+3]
        for k in range(n):
            t=k/n;f=lambda j:.5*(2*b[j]+(c[j]-a[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t*t+(3*b[j]-a[j]-3*c[j]+d[j])*t**3)
            o.append((f(0),f(1)))
    return o+[P[-2]]
def ribbon(P,w,taper=.5,wob=.6):
    """Outline of a stroke whose width breathes like a real marker."""
    p1,p2=R.random()*6,R.random()*6
    L=[0]
    for a,b in zip(P,P[1:]):L.append(L[-1]+math.dist(a,b))
    T=L[-1] or 1;A=[];B=[]
    for i,(x,y) in enumerate(P):
        q=P[min(i+1,len(P)-1)];r=P[max(i-1,0)];dx,dy=q[0]-r[0],q[1]-r[1];m=math.hypot(dx,dy) or 1
        s=L[i];e=min(s,T-s)/(w*2.2);k=min(1,taper+(1-taper)*e)
        h=w/2*k*(1+.16*math.sin(s/23+p1)+.08*math.sin(s/7+p2))
        jx=wob*math.sin(s/17+p2);x+=-dy/m*jx;y+=dx/m*jx
        A.append((x-dy/m*h,y+dx/m*h));B.append((x+dy/m*h,y-dx/m*h))
    c=A+B[::-1]
    d='M%.1f %.1f'%c[0]
    for i in range(1,len(c)-1):
        mx,my=(c[i][0]+c[i+1][0])/2,(c[i][1]+c[i+1][1])/2
        d+='Q%.1f %.1f %.1f %.1f'%(*c[i],mx,my)
    return d+'Z'
def s(pts,w=6,n=8,**k):return ribbon(cat([tuple(p) for p in pts],n),w,**k)
def ell(cx,cy,rx,ry=None,w=6,a0=-100,over=25,rot=0):
    ry=ry or rx;P=[]
    for i in range(0,41):
        a=math.radians(a0+(360+over)*i/40);g=1+.035*math.sin(a*2+cx)+.03*i/40
        P.append((cx+rx*g*math.cos(a),cy+ry*g*math.sin(a)))
    return ribbon(P,w)
def star(cx,cy,r,w=5):
    o=[];b=R.random()*40
    for k in range(4):
        a=math.radians(b+k*45+R.uniform(-7,7));q=r*R.uniform(.88,1.1);e=R.uniform(-.06,.06)*r
        o.append(s([(cx-q*math.cos(a),cy-q*math.sin(a)),(cx+e,cy-e),(cx+q*math.cos(a),cy+q*math.sin(a))],w))
    return o
def sun(cx,cy,r,w=6,n=11):
    o=[ell(cx,cy,r,w=w)]
    for k in range(n):
        a=math.radians(k*360/n+R.uniform(-5,5));u,v=r*1.38,r*R.uniform(1.72,1.95)
        o.append(s([(cx+u*math.cos(a),cy+u*math.sin(a)),(cx+v*math.cos(a),cy+v*math.sin(a))],w))
    return o
def moon(cx,cy,r,w=6):
    o=[ell(cx,cy,r,w=w,a0=60)]
    for k in range(4):
        x=cx+r*(.05+.2*k);h=(r*r-(x-cx)**2)**.5*.86
        o.append(s([(x+3,cy-h*.75),(x-2,cy),(x+2,cy+h*(.8-.1*k))],w*.7))
    return o
def wave(x0,x1,y,amp=12,step=62,w=6):
    P=[];x=x0;u=0
    while x<x1:
        P+=[(x,y+R.uniform(-2,2)),(x+step*.38,y-amp*R.uniform(.8,1.15)),(x+step*.62,y-amp*.55)];x+=step*R.uniform(.92,1.08)
    P.append((x1,y));return s(P,w)
def rain(x0,x1,y0,y1,n,l=34,w=5):
    o=[];c=int(math.sqrt(n*(x1-x0)/(y1-y0)))+1;r=max(1,round(n/c))
    for i in range(c):
        for j in range(r):
            x=x0+(x1-x0)*(i+.5*(j%2)+R.uniform(.05,.3))/c;y=y0+(y1-y0)*(j+R.uniform(.1,.6))/r;q=l*R.uniform(.7,1.2)
            o.append(s([(x,y),(x-q*.13,y+q*.5),(x-q*.3,y+q)],w))
    return o
def wheat(x,y,h,lean=0,w=5,k=6):
    tip=(x+lean,y-h);o=[s([(x,y),(x+lean*.25,y-h*.5),tip],w)]
    for i in range(k):
        t=1-.075*i;cx=x+lean*t**1.6;cy=y-h*t
        for sg in(-1,1):o.append(s([(cx,cy+9),(cx+sg*h*.05,cy-h*.012),(cx+sg*h*.062,cy-h*.062)],w*1.15))
    o.append(s([tip,(tip[0]+lean*.06,tip[1]-h*.1)],w*.7))
    return o
def flat(*a):
    o=[]
    for x in a:o+=x if isinstance(x,list) else [x]
    return o
