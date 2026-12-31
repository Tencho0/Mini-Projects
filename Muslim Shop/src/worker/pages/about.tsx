import type { FC } from 'hono/jsx';
import type { Course } from '../db/courses';
import { Layout, type Site } from '../ui/layout';
import { FreeButton } from '../ui/parts';

// Без лично име, докато собственикът не уточни съдържанието (FR-39).
export const About: FC<{ site: Site; course: Course | undefined }> = ({ site, course }) => (
  <Layout site={site} title="За нас" here="za-nas" description="Помагаме на повече хора да разберат исляма, на лесен и разбираем български. Вижте как се прави един урок и на какво държим.">
    <section class="sky">
      <div class="wrap ph g">
        <div><h1>Помагаме на повече хора да разберат исляма</h1>
          <p>Религията може да се обясни просто. Правим го на ясен български, с кратки анимирани уроци, които да гледате сами или с децата си.</p></div>
        <img class="round" src="/img/prayer.webp" width="1100" height="733" alt="Мъж и дете седят на килима в джамия" fetchpriority="high" />
      </div>
    </section>
    <section class="about">
      <div class="wrap two">
        <div><h2>Защо го правим</h2>
          <p>Може би сте започвали книга за исляма и сте спирали заради трудните думи. Или детето ви е питало за някой пророк, а вие сте се чудили как да му го обясните.</p>
          <p>Правим уроците за точно такива моменти. По една история наведнъж, разказана ясно и с уважение.</p>
          <p>Започнахме с кратки видеа в TikTok, Facebook и YouTube. Курсът ги подрежда, за да виждате как всяка история води към следващата.</p></div>
        <div><h2>Как се ражда един урок</h2>
          <ol class="steps" role="list">
            <li><span><b>Тръгваме от източниците</b>Първо проверяваме откъде идва историята</span></li>
            <li><span><b>Намираме простите думи</b>За да я разбере и човек, който я чува за пръв път</span></li>
            <li><span><b>Оживяваме я с анимация</b>Гледате и слушате едновременно, около 10 минути</span></li>
            <li><span><b>Показваме източниците</b>Стоят под урока, за да проверите сами</span></li>
          </ol></div>
      </div>
    </section>
    <section class="sky">
      <div class="wrap pad"><div class="row for"><h2>За кого е</h2>
        <ul class="incl" role="list">
          <li><b>Искате да познавате религията си по-добре</b><span>Започвате отначало и вървите със своето темпо.</span></li>
          <li><b>Търсите как да я предадете на децата си</b><span>Гледате заедно, а после има за какво да си говорите.</span></li>
          <li><b>Не сте мюсюлманин, но искате да разберете</b><span>Добре дошли сте. Обясняваме всичко от самото начало.</span></li>
        </ul></div></div>
    </section>
    <section class="navy">
      <div class="wrap pad"><h2>На какво държим</h2>
        <div class="never">
          <div><b>Уважение</b><p>Не изобразяваме пророци, ангели и сподвижници. Показваме места, природа и предмети.</p></div>
          <div><b>Проверими думи</b><p>Под всеки урок пише откъде идва разказът.</p></div>
          <div><b>Спокоен избор</b><p>Без броячи, без натиск и без измислени отзиви.</p></div>
          <div><b>Вашето лично пространство</b><p>Не показваме кой е купил курс и не даваме данните ви за реклама.</p></div>
        </div></div>
    </section>
    <section class="wrap end">
      <div class="panel">
        <div><h2>Започнете с една история</h2>
          <p class="muted">Първият урок е безплатен, без регистрация и трае около 10 минути.<br />За въпроси: <a class="lk" href={`mailto:${site.env.CONTACT_EMAIL}`}>{site.env.CONTACT_EMAIL}</a></p></div>
        <FreeButton course={course} />
      </div>
    </section>
  </Layout>
);
