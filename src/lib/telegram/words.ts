/**
 * Слова из чата — для бота в телеге (1.70): сколько раз какое слово сказали
 * за неделю, и какие из них новые.
 *
 * **Текст сообщений не хранится нигде.** Из сообщения достаются слова, к их
 * счётчикам прибавляется единица — и всё. Голос мопса так же когда-то мерили
 * по 7239 сообщениям: цифры и словарь взяты, цитаты — нет.
 *
 * «Новое» — то, чего не было в прошлых неделях и нет в служебных словах. Самая
 * первая неделя — точка отсчёта: новыми в ней было бы всё подряд.
 *
 * Без `server-only` и без импортов — проверяется прямо из node.
 */

/** Служебные и самые частые слова четырёх языков: они не сленг, сколько их ни пиши. */
const STOP = new Set(
  `
и в во не что он на я с со как а то все всё она так его но да ты к у же вы за бы по только ее её мне было вот от меня еще ещё нет о из ему теперь
когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ничего ей может они тут где есть надо ней для мы
тебя их чем была сам чтоб без будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой совсем ним здесь этом один почти мой тем чтобы
нее неё сейчас были куда зачем всех никогда можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая много разве
три эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между это эта эти этих это тебе твой твоя
твои мои мой моё мое наш наша наши ваш ваша ваши его её их свой своя свои который которая которые которое весь вся всё все сегодня завтра вчера
очень просто вообще тоже надо нужно хочу хочешь хотел знаю знаешь думаю будет будем буду есть было была были были сделать сделал делать иди идти
пойду пошли давай давайте ладно окей ок ага угу неа да нет привет пока спасибо пожалуйста почему зачем сколько когда где куда откуда какой какая
какие кто что чё че щас сейчас потом тогда там тут здесь туда сюда оттуда отсюда опять снова уже еще ещё тоже также либо или ли бы же ж вот вон
ну ой ай эх ох ах ух эй блин типа короче вроде кстати значит например наверное вообще-то просто прям прямо реально очень слишком самый самая самое
раз два три четыре пять один одна одно час часа часов минут день дня дней неделя неделе году год лет время раза
і й та що він на я з як а то все вона так його але так ти до у же ви за би по тільки її мені було ось від мене ще ні о із йому тепер коли навіть ну
якщо вже або бути був нього вас вам адже там потім себе нічого їй може вони тут де є треба ній для ми тебе їх чим була сам щоб без чого раз теж
собі під буде тоді хто цей того тому цього який зовсім ним цьому один майже мій тим щоб неї зараз були куди навіщо всіх ніколи можна при над
більше той через ці нас про всього них яка багато три цю моя краще чуть тому не можна такий їм завжди звичайно між це ця ці цих тобі твій твоя
мої наш наша наші ваш ваша ваші свій своя свої котрий котра котрі весь вся сьогодні завтра вчора дуже просто взагалі знаю думаю давай добре
привіт дякую чому скільки звідки
the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all would there
their what so up out if about who get which go me when make can like time no just him know take people into year your good some could them see
other than then now look only come its over think also back after use two how our work first well way even new want because any these give day
most us is are was were been has had did does doing done am im i'm it's dont don't yes yeah ok okay lol
der die das und in zu den ich nicht von sie ist des sich mit dem dass er es ein ja auch an als im ein eine einen einem einer eines auf so wie
aber noch nach bei hat wir was wird sind war dann oder nur schon wenn man mir mich dir dich ihr ihm ihn uns euch sein seine haben habe hast hatte
kann können kannst mal doch ganz gut heute morgen gestern bitte danke hallo nein
`
    .split(/\s+/)
    .filter(Boolean)
);

/** Слова из текста, нижним регистром, «ё» как «е». Ссылки, упоминания и команды не в счёт. */
export function wordsOf(text: string): string[] {
  const clean = text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/https?:\/\/\S+|www\.\S+/g, ' ')
    .replace(/[@#/]\S+/g, ' ');
  const out: string[] = [];
  for (const match of clean.matchAll(/\p{L}+(?:[-'’]\p{L}+)*/gu)) {
    const word = match[0];
    if (word.length < 3 || word.length > 24) continue;
    if (STOP.has(word)) continue;
    // «ахаха», «ыыыы», «хахах», «ммм»: две буквы на всё слово — это смех, а не слово.
    if (new Set(word).size <= 2 && word.length >= 3) continue;
    out.push(word);
    if (out.length >= 200) break;
  }
  return out;
}

/** Неделя по Цюриху, ISO: «2026-W50». Понедельник — первый день. */
export function weekOf(at: Date): string {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(at)
    .split('-')
    .map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const weekday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - weekday + 3); // четверг этой недели решает год
  const year = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  const week = 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/**
 * Неделя счётчиков: слово → [сколько раз, кто говорил]. «Кто» — битовая маска
 * по порядку в `people`, а сами люди — номера в телеге, не имена.
 */
export type WeekCounts = { people: number[]; words: Record<string, [number, number]> };

export const emptyWeek = (): WeekCounts => ({ people: [], words: {} });

/** Больше слов за неделю не держим: строка в базе не должна пухнуть от спама. */
const MAX_WORDS = 6000;

export function addWords(week: WeekCounts, sender: number, words: string[]): WeekCounts {
  let index = week.people.indexOf(sender);
  if (index === -1) {
    week.people.push(sender);
    index = week.people.length - 1;
  }
  const bit = index < 30 ? 1 << index : 0;
  for (const word of words) {
    const known = week.words[word];
    if (known) {
      known[0] += 1;
      known[1] |= bit;
    } else if (Object.keys(week.words).length < MAX_WORDS) {
      week.words[word] = [1, bit];
    }
  }
  return week;
}

const peopleIn = (mask: number) => mask.toString(2).replace(/0/g, '').length;

export type Slang = { w: string; n: number; by: number; week: string };

/**
 * Новые слова недели: не меньше трёх раз, не из прошлых недель и не из
 * словаря мопса. Выше — те, что подхватили несколько человек: общий сленг
 * важнее чьей-то одной привычки.
 */
export function pickSlang(week: WeekCounts, weekKey: string, seen: Set<string>, known: Set<string>, limit = 8): Slang[] {
  return Object.entries(week.words)
    .filter(([w, [n]]) => n >= 3 && !seen.has(w) && !known.has(w))
    .map(([w, [n, mask]]) => ({ w, n, by: peopleIn(mask), week: weekKey }))
    .sort((a, b) => b.n * b.by - a.n * a.by || b.n - a.n || a.w.localeCompare(b.w))
    .slice(0, limit);
}

/** Что запомнить как «уже было»: дважды и больше. Разовое слово ещё может стать сленгом. */
export function seenFrom(week: WeekCounts): string[] {
  return Object.entries(week.words)
    .filter(([, [n]]) => n >= 2)
    .map(([w]) => w);
}
