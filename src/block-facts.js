import { tr } from './i18n-rtl.js';
import { PROJECT } from './project.config.js';

// Chantan info card (Marketing & Sales / 14_Info-Card). Numbers are copied from it, not calculated.
// Parking is not shown on this site. Commercial space is a label only.
const L = (ka, en, ru) => ({ ka, en, ru, he: tr('he', en), ar: tr('ar', en) });
const S = (text) => L(text, text, text);
const row = (label, lines) => ({ label, lines });
const group = (title, rows) => ({ title, rows });

const common = (perFloor) => [
  group(L('ფუნქციები', 'Uses', 'Назначение'), [
    row(L('კომერციული სივრცე', 'Commercial space', 'Коммерческие площади'), [
      L('1 სართული, 1157.66 მ² (მხოლოდ წარწერა)', 'Floor 1, 1157.66 m² (label only)', '1 этаж, 1157,66 м² (только подпись)'),
    ]),
    row(L('საცხოვრებელი', 'Residential', 'Жильё'), [
      L('სართულები 2–18, სულ 210 ბინა', 'Floors 2–18, 210 apartments in all', 'Этажи 2–18, всего 210 квартир'),
      perFloor,
      L('სართულები 2–8 (ორივე ბლოკი): 5 სტუდიო, 11 ერთსაძინებლიანი, 4 ორსაძინებლიანი', 'Floors 2–8 (both blocks): 5 studios, 11 one-bedroom, 4 two-bedroom', 'Этажи 2–8 (оба блока): 5 студий, 11 с одной спальней, 4 с двумя спальнями'),
      L('სართულები 9–18: 1 სტუდიო, 5 ერთსაძინებლიანი, 1 ორსაძინებლიანი', 'Floors 9–18: 1 studio, 5 one-bedroom, 1 two-bedroom', 'Этажи 9–18: 1 студия, 5 с одной спальней, 1 с двумя спальнями'),
    ]),
    row(L('ჭერის სიმაღლე', 'Ceiling height', 'Высота потолка'), [L('3,00 მ', '3.00 m', '3,00 м')]),
  ]),
  group(L('ინფრასტრუქტურა', 'Amenities', 'Инфраструктура'), [
    row(L('ლობი', 'Lobby', 'Лобби'), [L('1 სართულზე, კონსიერჟის მომსახურებით', 'Floor 1, with concierge', '1 этаж, с консьержем')]),
    row(L('გამწვანებული ტერასა', 'Green terrace', 'Озеленённая терраса'), [L('2200 მ², +28.40 ნიშნული', '2200 m², level +28.40', '2200 м², отметка +28,40')]),
    row(L('პადელის კორტი', 'Padel court', 'Корт для падела'), [S('1')]),
    row(L('ფიტნეს დარბაზი', 'Gym', 'Фитнес-зал'), [L('1 სართული', 'Floor 1', '1 этаж')]),
    row(L('ლიფტები', 'Lifts', 'Лифты'), [L('3 სამგზავრო (სატვირთო)', '3 passenger (goods)', '3 пассажирских (грузовых)')]),
    row(L('კიბის უჯრედი', 'Stair cores', 'Лестничные клетки'), [S('2')]),
    row(L('ახლოს', 'Nearby', 'Рядом'), [L('კაფე-რესტორანი, აფთიაქი, საქართველოს ბანკი (სოლო)', 'Café-restaurant, pharmacy, Bank of Georgia (SOLO)', 'Кафе-ресторан, аптека, Банк Грузии (SOLO)')]),
  ]),
  group(L('ფასადი', 'Facade', 'Фасад'), [
    row(L('მასალა', 'Material', 'Материал'), [L('ტერაკოტა, კომპოზიტური პანელი', 'Terracotta, composite panel', 'Терракота, композитная панель')]),
  ]),
  group(L('მდებარეობა', 'Location', 'Расположение'), [
    row(L('მისამართი', 'Address', 'Адрес'), [PROJECT.address]),
    row(L('მეტრო (სამედიცინო)', 'Metro (Sameditsino)', 'Метро (Самедицино)'), [L('16 წუთი', '16 minutes', '16 минут')]),
    row(L('ავტობუსის გაჩერება', 'Bus stop', 'Автобусная остановка'), [L('6–9 წუთი', '6–9 minutes', '6–9 минут')]),
    row(L('რუკა', 'Map', 'Карта'), [{ ...S(PROJECT.map.google), href: PROJECT.map.google }]),
  ]),
];

const storeys = (n) => group(L('სართულიანობა', 'Storeys', 'Этажность'), [
  row(L('მიწისქვეშა', 'Below ground', 'Подземных'), [S('2')]),
  row(L('მიწის ზედა', 'Above ground', 'Надземных'), [S(String(n))]),
  ...(n === 18 ? [row(L('შენობის კონსტრუქციული სიმაღლე', 'Structural height', 'Конструктивная высота'), [L('64.83 მ', '64.83 m', '64,83 м')])] : []),
]);

export const BLOCK_FACT_IDS = ['A', 'B'];
export const BLOCK_FACTS = {
  A: [storeys(18), ...common(L('ბლოკი A: სართულზე 7 ბინა', 'Block A: 7 apartments a floor', 'Блок A: 7 квартир на этаже'))],
  B: [storeys(8), ...common(L('ბლოკი B: სართულზე 13 ბინა (სართულები 2–8)', 'Block B: 13 apartments a floor (floors 2–8)', 'Блок B: 13 квартир на этаже (этажи 2–8)'))],
};

export function factLine(line, lang) {
  if (!line) return '';
  return line[lang] || line.en || line.ka || '';
}
