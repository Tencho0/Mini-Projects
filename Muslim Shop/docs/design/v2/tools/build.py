"""Builds the prototype pages. Run: python tools/build.py"""
import os,re
from pen import *
import pen
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
def G(p,cls=''):return f'<g class="d {cls}">'+''.join(f'<path d="{x}"/>' for x in p)+'</g>'
def img(f,x,y,w,h,rot=0):
    t=f' transform="rotate({rot} {x+w/2} {y+h/2})"' if rot else ''
    return f'<image class="o" href="img/{f}.webp" x="{x}" y="{y}" width="{w}" height="{h}"{t}/>'
def svg(vb,*b,cls='',extra='aria-hidden="true"'):return f'<svg class="{cls}" viewBox="0 0 {vb}" {extra}>'+''.join(b)+'</svg>'

# ---------- scenes, 400x400, object stands on y=350 ----------
def ground(x0=30,x1=370,y=352):return s([(x0,y+2),(130,y-1),(260,y+2),(x1,y-1)],6)
def drop(x,y,h):return s([(x,y),(x-h*.3,y+h*.6),(x-h*.05,y+h),(x+h*.3,y+h*.66),(x+2,y+3)],5.5)
def sc_glina():
    pen.R.seed(3);return svg('400 400',img('glina',52,154,296,196),G(flat(ground(),drop(120,60,44),drop(200,34,50),drop(282,66,42),drop(238,104,30),drop(160,108,28))))
def sc_pero():
    pen.R.seed(4)
    def scr(y,x1):
        P=[];x=58
        while x<x1:P+=[(x,y),(x+9,y-pen.R.uniform(10,26)),(x+18,y+2)];x+=25
        return s(P,5)
    return svg('400 400',img('pero',75,212,250,137),G(flat(ground(),scr(80,340),scr(126,316),scr(172,230))))
def sc_korab():
    pen.R.seed(5);return svg('400 400',img('korab',62,205,276,119,4),G(flat(rain(40,370,24,190,17,38),wave(14,386,322,13,58,7),wave(40,372,350,11,56,6),wave(90,330,376,9,52,5))))
def sc_viatar():
    pen.R.seed(6)
    def g(y,x0,x1,r):return s([(x0,y),(x0+(x1-x0)*.4,y-10),(x1,y-2),(x1+r,y-r),(x1+r*.2,y-r*1.9),(x1-r*.6,y-r*1.1),(x1,y-r*.6)],8)
    return svg('400 400',G([g(170,40,250,42),g(226,70,300,34),g(282,30,220,38),s([(120,336),(220,328),(340,338)],8)]))
def sc_voda():
    pen.R.seed(7);return svg('400 400',img('voda',70,184,260,165),G(flat(ground(),s([(176,14),(181,70),(174,120),(179,182)],7),s([(200,30),(204,80),(198,130),(202,176)],7),s([(225,14),(221,70),(227,120),(222,182)],7))))
def sc_bradva():
    pen.R.seed(8);return svg('400 400',img('bradva',72,44,216,151),G([s([(222,186),(222,270),(214,372),(238,390),(276,386),(281,300),(283,186)],7)]))
def sc_nosht():
    pen.R.seed(9);return svg('400 400',img('sandali',58,216,264,130),G(flat(ground(),moon(300,84,34,6),star(70,70,20,5),star(178,50,16,5),star(120,150,17,5),star(222,146,14,5),star(350,176,15,5))))
def sc_dolina():
    pen.R.seed(10);return svg('400 400',img('chasha',146,212,112,139),G(flat(s([(8,214),(70,130),(118,80),(160,140),(186,186)],7),s([(166,160),(236,66),(282,34),(334,104),(394,206)],7),s([(280,64),(286,100),(276,134)],5),s([(116,106),(120,136),(112,160)],5),ground())))
def sc_zarno():
    pen.R.seed(11);return svg('400 400',img('zarno',92,152,216,198),G(flat(ground(),wheat(170,158,120,-34),wheat(200,154,140,0),wheat(230,158,122,34))))
def sc_riza():
    pen.R.seed(12);return svg('400 400',img('riza',106,48,192,304),G(flat(star(56,70,20,5),star(60,180,16,5),star(48,296,20,5),star(350,90,18,5),star(346,204,20,5),star(356,312,16,5))))

# ---------- wide frames for the player, 1280x640 ----------
def wide_glina():
    pen.R.seed(14)
    dr=[drop(x,y,h) for x,y,h in[(150,90,54),(262,210,38),(330,60,46),(452,130,40),(560,44,58),(676,96,46),(770,40,40),(880,150,52),(1000,60,44),(1090,200,40),(1180,100,54)]]
    return svg('1280 640',img('glina',418,262,440,292),G(flat(s([(-20,556),(300,551),(700,557),(1000,551),(1300,556)],9),dr)),extra='aria-hidden="true" preserveAspectRatio="xMidYMid slice"')
def wide_korab():
    pen.R.seed(15)
    return svg('1280 640',img('korab',440,268,400,173,5),G(flat(rain(20,1290,20,250,46,56,8),wave(-20,1310,438,19,84,10),wave(-60,1310,492,17,80,9),wave(-10,1310,546,14,78,8),wave(-40,1310,600,12,74,7))),extra='aria-hidden="true" preserveAspectRatio="xMidYMid slice"')
def booklet():
    pen.R.seed(16)
    ln=''.join(f'<path d="{s([(452,y),(560,y-2),(690,y+1)],3)}"/>' for y in(250,290,330,370,410))
    return svg('760 520','<g transform="rotate(-3 380 260)"><path d="M40 60H380V480H40z" fill="#fff"/><path d="M380 60H720V480H380z" fill="#fff"/><path d="M380 60h26v420h-26z" fill="#1b1b20" opacity=".08"/>',img('m/glina',92,196,236,157),G([drop(150,100,40),drop(212,78,44),drop(274,104,38),s([(76,356),(210,352),(344,357)],5)]),f'<g fill="#1b1b20"><text x="450" y="130" class="bk">Глината</text><text x="450" y="172" class="bt">Какво запомнихте</text><text x="450" y="198" class="bt">от историята?</text>{ln}</g></g>')
# ---------- hero: one shirt, four moments ----------
def hero():
    pen.R.seed(21)
    x,y,w,h=214,58,494,783
    st=[(96,120,27),(214,48,20),(60,300,23),(150,440,29),(52,590,21),(752,300,25),(846,430,29),(764,560,21),(858,690,25),(742,54,21),(160,726,23)]
    a=[star(*p,6.5) for p in st]+[sun(812,166,48,7),[]]
    a[-1]=moon(150,225,42,6.5)
    dream=''.join(G(k,'k') for k in a)
    # false blood: one angry scribble smeared across the chest
    z=[]
    for i in range(17):
        u=i/16;m=(1-abs(u-.45)*1.25)
        z.append((360+u*185+pen.R.uniform(-9,9),(300+u*70)+(-1 if i%2 else 1)*(78*m+pen.R.uniform(0,26))))
    B=[s(z,11),drop(424,470,40),drop(478,498,58),drop(530,462,34)]
    # torn from behind: the cloth is really missing, the edge is drawn
    LX=[(392,846),(398,806),(384,774),(400,738),(386,702),(404,662),(394,626),(412,580),(406,540),(420,486)]
    RX=[(420,486),(424,548),(438,584),(428,628),(444,668),(432,706),(450,744),(438,782),(456,814),(450,846)]
    rip='<path class="hole" d="M'+'L'.join(f'{q[0]} {q[1]}' for q in LX+RX)+'Z"/>'
    T=[ribbon(k,9,wob=0) for k in (LX,RX)]
    # sight returns: night turns to day (background changes in CSS), one risen sun. Never rays around the shirt itself
    D=sun(838,112,46,8,12)
    return svg('920 900',f'<image class="front" href="img/riza.webp" x="{x}" y="{y}" width="{w}" height="{h}"/><image class="back" href="img/riza.webp" x="{x}" y="{y}" width="{w}" height="{h}" transform="translate({2*x+w} 0) scale(-1 1)"/>',f'<g data-s="0">{dream}</g>',f'<g data-s="1">{G(B)}</g>',f'<g data-s="2">{rip}{G(T)}</g>',f'<g data-s="3">{G(D)}</g>',cls='shirt',extra='role="img" aria-label="Стара ленена риза, около която са нарисувани звезди, слънце и луна"')

# ---------- lessons (example programme) ----------
P='мир на него'
L=[('Адем','Глината','Коран 55:14','saf',sc_glina,'Безплатен','glina'),
('Идрис','Перото','Коран 19:56-57. Перото идва от предания','sky',sc_pero,'Готов','pero'),
('Нух','Корабът','Коран 54:13','teal',sc_korab,'Готов','korab'),
('Худ','Вятърът','Коран 69:6','ink',sc_viatar,'Излиза до 15 март',''),
('Салих','Водата','Коран 26:155','pink',sc_voda,'Излиза до 1 април','voda'),
('Ибрахим','Брадвата','Коран 21:57-58. Брадвата идва от тафсирите','red',sc_bradva,'Излиза до 15 април','bradva'),
('Лут','Нощният път','Коран 11:81','ink',sc_nosht,'Излиза до 1 май','sandali'),
('Исмаил','Долината','Коран 14:37','pink',sc_dolina,'Излиза до 15 май','chasha'),
('Якуб','Зърното','Коран 12:63-65','teal',sc_zarno,'Излиза до 1 юни','zarno'),
('Юсуф','Ризата','Коран 12:18, 12:25-28, 12:93-96','indigo',sc_riza,'Излиза до 30 юни','riza')]
def cell(i,link=True,done=None):
    n,o,v,c,f,st,_=L[i];ready=i<3
    art=f().replace('href="img/','href="img/'+'m/')
    inner=f'{art}<span class="cap"><b>{o}</b><span>{n} <i>({P})</i></span><em>{done or st}</em></span>'
    t='a' if ready and link else 'div'
    h=f' href="urok.html"' if t=='a' else ''
    return f'<li class="cell {c}{"" if ready else " soon"}"><{t}{h}>{inner}</{t}></li>'
def wall(done=None):return '<ol class="wall" role="list">'+''.join(cell(i,True,(done or {}).get(i)) for i in range(10))+'</ol>'

# ---------- shell ----------
def page(name,title,body,nav='guest',theme='#26358c',top='indigo',script=''):
    links={'guest':[('index.html#kursove','Курсове'),('#','За нас'),('moite-kursove.html','Вход')],'user':[('index.html#kursove','Курсове'),('moite-kursove.html','Моите курсове'),('#','Профил')]}[nav]
    nv=''.join(f'<a href="{h}"{" aria-current=page" if h==name else ""}>{t}</a>' for h,t in links)
    H=f'''<!doctype html>
<html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="{theme}">
<title>{title}</title><link rel="icon" href="img/znak.svg"><link rel="preload" href="fonts/sofia-sans-extra-condensed-cyrillic.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="style.css"></head>
<body><a class="skip" href="#main">Към съдържанието</a>
<header class="top {top}"><div class="wrap"><a class="brand" href="index.html">Мюсюлмански<br>магазин</a><nav aria-label="Основна">{nv}</nav></div></header>
<main id="main">{body}</main>
<footer class="ink"><div class="wrap"><a class="brand" href="index.html">Мюсюлмански<br>магазин</a><div class="cols"><div><h2>Разгледай</h2><a href="index.html#kursove">Курсове</a><a href="#">За нас</a><a href="#">TikTok</a><a href="#">Facebook</a><a href="#">YouTube</a></div><div><h2>Помощ</h2><a href="#">Как се плаща</a><a href="#">Проблем с видеото</a><a href="#">Пишете ни</a></div><div><h2>Правна информация</h2><a href="#">Условия</a><a href="#">Поверителност</a><a href="#">Откажете се от договора тук</a></div></div><small>Дизайнерска проба. Програмата, датите и източниците са примерни.</small></div></footer>{script}</body></html>'''
    open(os.path.join(OUT,name),'w',encoding='utf8',newline='\n').write(H)

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'pages.py'),encoding='utf8').read())
