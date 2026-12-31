"""Small copies for the wall: img/m (photo, 480 px)."""
import os,glob
from PIL import Image
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','img')
os.makedirs(os.path.join(R,"m"),exist_ok=True)
for f in glob.glob(os.path.join(R,'*.webp')):
    n=os.path.basename(f)
    if n=='list.webp':continue
    im=Image.open(f).convert('RGBA')
    a=im.copy();a.thumbnail((480,480));a.save(os.path.join(R,'m',n),quality=74,method=6)
