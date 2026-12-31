import type { FC, PropsWithChildren } from 'hono/jsx';
import type { Course } from '../db/courses';
import { revolut } from '../domain/orders';
import { price } from '../lib/text';
import { Layout, type Site } from '../ui/layout';
import { Icon, courseUrl } from '../ui/parts';

/** id е постоянен адрес: праща се в писма. words са думи за търсенето, които не са в текста. */
const A: FC<PropsWithChildren<{ id: string; q: string; words: string }>> = ({ id, q, words, children }) => (
  <details id={id} data-w={words}><summary>{q}<Icon name="caret-right" /></summary><p class="muted">{children}</p></details>
);

/** Въпросите след превода. Показват се и в самата заявка. */
export const PAYMENT_ANSWERS = [
  { id: 'kolko-se-chaka', q: 'Колко се чака?', words: 'платих плащане чакам няма достъп кога активиране',
    text: 'Обикновено отваряме курса до 24 часа, след като преводът пристигне. Някои банки изпращат парите на следващия работен ден. Докъде е стигнала заявката, пише в „Профил“.' },
  { id: 'zabraven-kod', q: 'Забравих да напиша кода', words: 'платих основание грешен код',
    text: 'Не превеждайте отново. Търсим превода по име и сума. Ако до един ден няма достъп, пишете ни кога и от чие име е преводът.' },
  { id: 'greshna-suma', q: 'Преведох грешна сума', words: 'платих надплатих',
    text: 'Ако сте превели по-малко, можете да доплатите разликата или да ви върнем парите. Ако е повече, отваряме курса и връщаме разликата.' },
];

export const Help: FC<{ site: Site; course: Course | undefined }> = ({ site, course }) => {
  const mail = site.env.CONTACT_EMAIL;
  return (
    <Layout site={site} title="Помощ" description="Отговори за плащането, входа, гледането на уроците и връщането на пари." scripts={['/copy.js', '/help.js']}>
      <section class="sky help">
        <div class="wrap ph">
          <h1>С какво да помогнем?</h1>
          <form class="find" id="find" role="search" hidden>
            <label for="q">Търсете с една-две думи</label><input id="q" type="search" autocomplete="off" /><Icon name="magnifying-glass" />
          </form>
          <p class="said" id="found" role="status"></p>
          <div class="quick"><h2>Бърза помощ</h2>
            <div class="top3">
              <a href="#kolko-se-chaka"><Icon name="clock" /><b>Платих, но нямам достъп</b><span>Колко се чака и какво да направите</span></a>
              <a href="#zabravena-parola"><Icon name="lock-simple" /><b>Не мога да вляза</b><span>Как да смените паролата си</span></a>
              <a href="#ne-tragva"><Icon name="play" /><b>Видеото не тръгва</b><span>Отворете го извън TikTok</span></a>
            </div></div>
        </div>
      </section>
      <div class="wrap hlp">
        <nav class="side2" aria-label="Теми">
          <a href="#plashtane">Плащане</a><a href="#vhod">Вход</a><a href="#gledane">Гледане</a><a href="#vrashtane">Връщане на пари</a><a href="#pishete-ni">Пишете ни</a>
        </nav>
        <div>
          {!course?.salesOpen && <p class="note soon"><b>Регистрацията и поръчките още не са отворени.</b> Отговорите за плащане и вход показват как ще работят. Безплатният урок се гледа и сега, без регистрация.</p>}
          <section id="plashtane"><h2>Плащане</h2>
            <div class="slip">
              <div><h3>Така изглежда преводът</h3><p>Примерни данни. Истинските ги виждате в заявката си, с бутон „Копирай“ до всяко поле.</p></div>
              <dl>
                <div><dt>Получател</dt><dd>Името от заявката</dd></div>
                <div><dt>IBAN</dt><dd>BG00 TEST 0000 0000 0000 00</dd></div>
                <div><dt>Сума</dt><dd>{course ? price(course.priceCents) : 'Сумата от заявката'}</dd></div>
                <div class="hot"><dt>Основание</dt><dd>482919<small>Само кодът, без други думи</small></dd></div>
              </dl>
            </div>
            <A id="kak-se-plashta" q="Как се плаща?" words="плащане платя превод банка карта">Подавате заявка от {course ? <a class="lk" href={`${courseUrl(course)}#poruchka`}>страницата на курса</a> : 'страницата на курса'} и виждате код, сума, получател и IBAN. Въвеждате ги в банковото си приложение. В основанието пишете само кода. {revolut(site.env) && ' Можете да платите и през Revolut: в заявката има бутон, а кодът се пише в бележката.'} Данните стоят в „Профил“, ако ви потрябват пак.</A>
            {PAYMENT_ANSWERS.map((a) => <A id={a.id} q={a.q} words={a.words}>{a.text}</A>)}
          </section>
          <section id="vhod"><h2>Вход</h2>
            <A id="nyama-pismo" q="Не получавам писмо" words="имейл регистрация потвърждение спам не мога да вляза">Вижте в папка „Спам“ и проверете дали адресът е изписан правилно. След минута можете да поискате ново. Ако пак не дойде, пробвайте с Google или с друг имейл.</A>
            <A id="zabravena-parola" q="Забравих си паролата" words="вход не мога да вляза влизане логин акаунт">На страницата за вход натиснете „Забравена парола“ и напишете имейла си. Ще получите линк за нова.</A>
            <A id="smenen-imeyl" q="Искам да сменя имейла си" words="поща адрес акаунт">Става от „Профил“. Курсовете и мястото, докъдето сте стигнали, остават. Ако нямате достъп до старата поща, пишете ни.</A>
          </section>
          <section id="gledane"><h2>Гледане</h2>
            <A id="ne-tragva" q="Видеото не тръгва в TikTok" words="клип facebook instagram не работи не се пуска">Копирайте линка и го отворете в Chrome или Safari. Браузърът в самия TikTok понякога спира видеото.</A>
            <A id="prekasva" q="Видеото прекъсва" words="клип спира зарежда бавно интернет">Проверете връзката и натиснете „Опитай пак“. Продължава оттам, където е спряло.</A>
            <A id="drugo-ustroystvo" q="Мога ли да гледам от друго устройство?" words="телефон таблет компютър телевизор">Да. Влезте със същия имейл и продължете оттам, докъдето сте стигнали.</A>
            <A id="knizhka" q="Книжката не се отваря" words="pdf изтегляне принтиране">Тя е PDF файл. Свалете я от „Моите курсове“ и я отворете с Adobe Acrobat Reader или друга програма за PDF.</A>
          </section>
          <section id="vrashtane"><h2>Връщане на пари</h2>
            <A id="vrashtane-na-pari" q="Мога ли да си върна парите?" words="връщане отказ рекламация възстановяване">Пишете ни или попълнете <a class="lk" href="/otkaz">отказ от договора</a>. Става онлайн и без вход, с кода на заявката, името и имейла ви. Сумата се връща по сметката, от която сте платили. Точните условия ще бъдат тук, преди да отворим поръчките.</A>
          </section>
        </div>
      </div>
      <section class="navy" id="pishete-ni">
        <div class="wrap ask">
          <div><h2>Не намерихте отговор?</h2><p>Пишете ни. Обикновено отговаряме до 24 часа.</p><p class="mail" id="mail">{mail}</p>
            <div class="acts"><a class="btn" href={`mailto:${mail}`}>Напиши имейл</a>
              <button class="cp" type="button" data-copy="mail" aria-label="Копирай имейла" hidden><Icon name="copy" /><span>Копирай</span></button></div>
            <p class="skip" id="said" role="status"></p></div>
          <div><h3>За да помогнем от първия път, напишете</h3>
            <ul role="list"><li>При плащане: кода на заявката и от чие име е преводът</li><li>При вход: с кой имейл сте се регистрирали</li><li>При видео: кой урок, какъв телефон и браузър</li></ul>
            <p>Не ни пращайте паролата си. Никога няма да ви я поискаме.</p></div>
        </div>
      </section>
    </Layout>
  );
};
