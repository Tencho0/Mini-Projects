"""Downloads the free photos (Unsplash licence), fonts (OFL) and icons (Phosphor, MIT) used by the three variants."""
import urllib.request as U,io,re,os,concurrent.futures as cf
from PIL import Image
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'))
H={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36'}
get=lambda u:U.urlopen(U.Request(u,headers=H),timeout=30).read()
P={'adem':('1794640346873-80c363588960',900),'idris':('1567712631541-12e7def8aa20',900),'nuh':('1514747975201-4715db583da9',1400),'hud':('1674109832097-676d0a916e1e',900),'salih':('1767201808465-76c84406bec7',900),'ibrahim':('1464808646948-8f732deb6e4b',900),'lut':('1593995774667-437a7378cfb2',900),'ismail':('1611522135886-a632d94ff6ae',900),'yakub':('1593455071238-92dd081a39b1',900),'yusuf':('1770251693846-4167f4c049c6',1600),
'family':('1649030839339-3d117544fcb4',1500),'mosque-wide':('1581073107630-95747d589483',2200),'mosque-light':('1776236035171-65a00b623fb7',1300),'quran-light':('1644461561916-2acd569906b0',2200),'quran-stand':('1624862762003-8b04581301aa',1300),'prayer':('1602797992680-57a4964033e9',1600)}
def ph(x):
    n,(i,w)=x;im=Image.open(io.BytesIO(get(f'https://images.unsplash.com/photo-{i}?w={w}&q=85&fm=jpg'))).convert('RGB');im.save(f'img/{n}.webp',quality=78,method=6)
    return n,im.size,os.path.getsize(f'img/{n}.webp')//1024
def fo(x):
    k,q=x;css=get('https://fonts.googleapis.com/css2?family='+q).decode();o=[]
    for s,u in re.findall(r'/\* ([\w-]+) \*/.*?url\((.*?)\)',css,re.S):
        if s in('latin','cyrillic'):open(f'fonts/{k}-{s}.woff2','wb').write(get(u));o.append(s)
    return k,o
def ic(x):
    n,w=x;f=n+('-'+w if w!='regular' else '');open(f'icons/{n}.svg','wb').write(get(f'https://unpkg.com/@phosphor-icons/core@2.1.1/assets/{w}/{f}.svg'));return n
def google():
    """Official "G" from Google's sign-in bundle, and Google Sans Medium with only the letters of the button."""
    import zipfile,urllib.parse as q
    z=zipfile.ZipFile(io.BytesIO(get('https://developers.google.com/static/identity/images/signin-assets.zip')))
    n=next(n for n in z.namelist() if 'MACOSX' not in n and 'PNG @4x/Light' in n and 'Show text=No, Shape=Square' in n)
    Image.open(io.BytesIO(z.read(n))).convert('RGB').crop((36,36,124,124)).save('img/google-g.webp',lossless=True)
    css=get('https://fonts.googleapis.com/css2?family=Google+Sans:wght@500&text='+q.quote('Вход с Google')).decode()
    open('fonts/google-sans-button.woff2','wb').write(get(re.search(r'url\((.*?)\)',css)[1]));return css
with cf.ThreadPoolExecutor(6) as ex:
    print(*ex.map(ph,P.items()),sep='\n')
    print(*ex.map(fo,{'onest':'Onest:wght@100..900','manrope':'Manrope:wght@200..800','literata':'Literata:opsz,wght@7..72,300..800','source':'Source+Sans+3:wght@300..800'}.items()))
    print(*ex.map(ic,[('play','fill'),('check','bold'),('arrow-right','regular'),('book-open-text','regular'),('clock','regular'),('device-mobile','regular'),('lock-simple','regular'),('caret-right','bold'),('copy','regular'),('magnifying-glass','bold'),('house','regular'),('receipt','regular'),('users-three','regular'),('film-strip','regular'),('chart-bar','regular'),('warning-circle','fill')]))
google()
