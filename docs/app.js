/* ŞarjHesap web sürümü. Android uygulamasıyla aynı hesap ve metinler (kaynak: yuksekgerilimtr/sarjhesap). */
'use strict';

const VERSION = '1.0 (web)';
const REMOTE_URL = 'https://raw.githubusercontent.com/yuksekgerilimtr/sarjhesap-veri/main/prices.json';
const PRICES_KEY = 'sarjhesap.prices';
const SAVED_KEY = 'sarjhesap.saved';
const TIP_KEY = 'sarjhesap.installTipClosed';

/* ================= Hesap (Calc.kt, Model.kt) ================= */

const CHARGING_LOSS = 1.10;
const DEFAULT_CARRYING_RATE = 0.19;
const TYPICAL_KWH_PER_100 = 16.0;
const HOME_SHARE_WITH_HOME = 0.7;
const INSTALLATION_DEFAULT = '15000';

const USAGE = {
  CITY: { label: 'Şehir içi', kwh: 14.0 },
  MIXED: { label: 'Karışık', kwh: 16.0 },
  HIGHWAY: { label: 'Çoğunlukla otoyol', kwh: 18.0 },
};
const EV_SIZE = {
  SMALL: { label: 'Küçük şehir arabası', delta: -2.0 },
  MEDIUM: { label: 'Orta boy aile arabası', delta: 0.0 },
  LARGE: { label: 'Büyük, SUV', delta: 3.0 },
};
const FUEL = {
  BENZIN: { label: 'Benzin', fuelName: 'Benzin', consumption: 6.5 },
  DIZEL: { label: 'Dizel', fuelName: 'Motorin', consumption: 5.5 },
  LPG: { label: 'LPG', fuelName: 'LPG', consumption: 8.5 },
  HIBRIT: { label: 'Hibrit', fuelName: 'Benzin', consumption: 4.5 },
  PHEV: { label: 'Plug-in hibrit', fuelName: 'Benzin', consumption: 6.0 },
};
function fuelPriceOf(fuel, d) {
  if (fuel === 'DIZEL') return d.motorin;
  if (fuel === 'LPG') return d.lpg;
  return d.benzin;
}
function evKwh(size, usage) { return USAGE[usage].kwh + EV_SIZE[size].delta; }

function parsePrices(o) {
  const range = (arr) => {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const v = arr.map(Number);
    return { min: Math.min(...v), max: Math.max(...v) };
  };
  return {
    updated: String(o.updated),
    benzin: Number(o.fuel.benzin),
    motorin: Number(o.fuel.motorin),
    lpg: Number(o.fuel.lpg),
    fuelRegion: o.fuel.region || '',
    homeElectricity: Number(o.homeElectricity),
    operators: o.operators.map((op) => ({ name: op.name, ac: range(op.ac), dc: range(op.dc) })),
  };
}
function withType(d, dc) {
  return d.operators
    .map((op) => ({ op, range: dc ? op.dc : op.ac }))
    .filter((x) => x.range)
    .sort((a, b) => a.range.max - b.range.max || a.range.min - b.range.min);
}
function averageStationPrice(d, dc) {
  const list = withType(d, dc);
  if (!list.length) return 0;
  return list.reduce((s, x) => s + (x.range.min + x.range.max) / 2, 0) / list.length;
}

function calculate(i) {
  const blended = i.homeShare * i.homePrice + (1 - i.homeShare) * i.stationPrice;
  const s = i.currentElectricShare;
  const fuelPer100 = (1 - s) * i.fuelLitersPer100 * i.fuelPrice + s * i.currentKwhPer100 * CHARGING_LOSS * blended;
  const evPer100 = i.evKwhPer100 * CHARGING_LOSS * blended;
  const hundreds = i.yearlyKm / 100;
  const r = {
    fuelYearly: hundreds * fuelPer100,
    evYearly: hundreds * evPer100,
    fuelPer100, evPer100,
    maintenanceTaxSaving: i.maintenanceTaxSaving,
    insuranceExtra: i.insuranceExtra,
  };
  r.energySavingYearly = r.fuelYearly - r.evYearly;
  r.savingYearly = r.energySavingYearly + r.maintenanceTaxSaving - r.insuranceExtra;
  r.savingMonthly = r.savingYearly / 12;
  r.saving5Years = r.savingYearly * 5;
  return r;
}

function purchase(p, savingYearly) {
  const invest = p.evPrice - p.currentCarSale + p.installation;
  const carrying = Math.max(invest, 0) * p.carryingRate;
  let breakEven;
  if (savingYearly <= 0) breakEven = 0;
  else if (p.carryingRate > 0) breakEven = savingYearly / p.carryingRate;
  else breakEven = null;
  return {
    netInvestment: invest,
    paybackYears: savingYearly > 0 && invest > 0 ? invest / savingYearly : null,
    breakEvenInvestment: breakEven,
    carryingCostYearly: carrying,
    netResultYearly: savingYearly - carrying,
    paybackImmediate: invest <= 0 && savingYearly >= 0,
    cashFreed: invest <= 0,
  };
}

/* ================= Biçimler (Format.kt) ================= */

const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const lira0 = (v) => nf0.format(v === 0 ? 0 : v);
const num2 = (v) => nf2.format(v);

function parseInput(s) {
  const t = String(s ?? '').trim().replace(/ /g, '');
  if (!t) return null;
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
  const u = t.replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(u)) return null;
  const n = Number(u);
  return Number.isFinite(n) ? n : null;
}
function toInput(v) {
  const r = Math.round(v * 100) / 100;
  const s = r === Math.floor(r) ? String(Math.trunc(r)) : String(r);
  return s.replace('.', ',');
}
function moneyWords(v) {
  const n = Math.round(v);
  const million = Math.floor(n / 1e6);
  const thousand = Math.floor((n % 1e6) / 1000);
  const rest = n % 1000;
  const parts = [];
  if (million > 0) parts.push(`${million} milyon`);
  if (thousand === 1) parts.push('bin'); else if (thousand > 0) parts.push(`${thousand} bin`);
  if (rest > 0 || parts.length === 0) parts.push(`${rest}`);
  return parts.join(' ') + ' lira';
}
function yearsMonths(years) {
  const total = Math.max(1, Math.round(years * 12));
  const y = Math.floor(total / 12), m = total % 12;
  if (y === 0) return `${m} ay`;
  if (m === 0) return `${y} yıl`;
  return `${y} yıl ${m} ay`;
}
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
function prettyDate(iso) {
  const p = String(iso).split('-').map(Number);
  if (p.length !== 3 || p.some(isNaN)) return iso;
  return `${p[2]} ${MONTHS[p[1] - 1]} ${p[0]}`;
}
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const moneyHint = (s) => { const v = parseInput(s); return v != null && v >= 10000 ? `Yani ${moneyWords(v)}` : null; };

/* ================= Metinler (Texts.kt) ================= */

const info = (title, body) => ({ title, items: [{ title: '', body }] });
const CARRYING_BODY =
  'Bu parayı arabaya vermeseydin bankada faiz getirirdi. ' +
  'Ayrıca yeni araba, şu anki arabandan daha hızlı değer kaybeder, çünkü arabalar en çok ilk yıllarında değer kaybeder. ' +
  'Elektrikli arabalarda bu kayıp genelde daha da büyüktür. ' +
  'Teknoloji hızlı ilerliyor, yeni modeller daha uzun menzille ve daha ucuza çıkıyor, ' +
  'ikinci el alıcısı da yıpranmış bataryadan çekiniyor. ' +
  'İkisi birlikte, arabaya yatırdığın her 100 liranın yılda yaklaşık 19 lirasını eritir. ' +
  'Büyük tutarlı yatırımlarda bu hesabın yapılması esastır.';

const T = {
  AUTHORITY: 'Bu hesap yöntemi, endüstri mühendisliği alanında doktora sahibi bir öğretim üyesi tarafından hazırlanmıştır. ' +
    'Büyük yatırım kararlarında mühendislerin kullandığı yöntemle hesaplanır.',
  CONTACT_EMAIL: 'iletisim@yuksekgerilim.com',
  SITE: 'yuksekgerilim.com',
  PRIVACY_PAGE: 'yuksekgerilim.com/sarjhesap-gizlilik',
  EMPTY_CARD: "Değerleri kontrol et. Kendi bilgilerini yaz, sonra Hesapla'ya bas.",
  LIVE_UPDATE: 'Bir değeri değiştirdiğinde sonuç kendiliğinden güncellenir.',
  DISCLAIMER: 'Bu hesap yatırım tavsiyesi değildir. Fiyatlar bilgi amaçlıdır, şarj etmeden ve araç almadan önce güncel fiyatları kontrol et.',
  SECTION_CURRENT: 'Şu an kullandığın araba',
  SECTION_CURRENT_SUB: 'Bu bölüme bugün kullandığın arabanın bilgilerini yaz.',
  SECTION_EV: 'Almayı düşündüğün elektrikli araba',
  SECTION_EV_SUB: 'Bu bölüm henüz almadığın elektrikli araba için. Modelini bilmiyorsan hazır değerleri bırak.',
  SECTION_DETAILS: 'Ayrıntılar (bilenler için)',
  SECTION_DETAILS_SUB: 'Hesapta kullanılan diğer bilgiler. Hepsi hazır doldurulmuştur. Bilmiyorsan dokunma.',
  SUB_CURRENT: 'Şu anki araban',
  SUB_EV: 'Elektrikli araba',
  SECTION_OTHER: 'İki araba arasındaki diğer farklar',
  SECTION_PURCHASE: 'Satın alma hesabı',
  Q_FUEL: 'Araban ne yakıyor?',
  Q_KM: 'Yılda kaç km yapıyorsun?',
  Q_CONSUMPTION: "100 km'de kaç litre yakıyor?",
  Q_SALE: 'Arabanı satsan eline kaç para geçer?',
  Q_SIZE: 'Nasıl bir araba düşünüyorsun?',
  Q_USAGE: 'Çoğunlukla nerede kullanacaksın?',
  Q_HOME: 'Evde ya da sitende şarj edebilecek misin?',
  Q_PRICE: 'Fiyatı ne kadar?',
  MAP_HINT: 'Bir firmaya dokunursan, haritada sana en yakın istasyonlar açılır.',
  APP_ONLY_MSG: "Bu firmanın istasyonları Google Haritalar'da görünmüyor. İstasyonları firmanın kendi uygulamasındaki haritada bulabilirsin.",
  MAP_OR_APP_MSG: "Bu firmanın bazı istasyonları Google Haritalar'da görünmüyor. Haritada yakınında istasyon göremezsen firmanın kendi uygulamasına bak.",
  MAP_HINT_NOTE: 'Yakınında o firmanın istasyonu yoksa harita başka firmaların istasyonlarını da gösterebilir.',
  CARRYING_HINT: "Hazır gelen oran 19. Bunun 4'ü kaçan faiz, 15'i yeni arabanın eskisinden daha hızlı değer kaybetmesi.",

  chargeTypes: { title: 'Hızlı ve yavaş şarj', items: [
    { title: 'Hızlı şarj (DC)', body: 'Yolda ve istasyonlarda kullanılan hızlı şarj. Arabayı yarım saat civarında doldurur. Daha pahalıdır.' },
    { title: 'Yavaş şarj (AC)', body: 'AVM, otopark ve iş yerlerindeki şarj. Birkaç saat sürer. Daha ucuzdur.' },
  ] },
  perKwh: info('₺/kWh', '1 birim elektriğin fiyatı. kWh, elektriğin ölçü birimidir. Evinin elektrik faturasında da bu birim yazar.'),
  per100: info('100 km tutarı', 'Orta boy bir elektrikli araçla o firmada şarj edip 100 km gitmenin yaklaşık maliyeti.'),
  fuelTypes: { title: 'Araban ne yakıyor?', items: [
    { title: 'Benzin / Dizel / LPG', body: 'Şu an kullandığın arabanın yakıtını seç.' },
    { title: 'Hibrit', body: 'Hem benzin motoru hem elektrik motoru olan ama prize takılmayan araç. Kendi kendini şarj eder.' },
    { title: 'Plug-in hibrit', body: 'Hem benzinle hem elektrikle giden ve prize takılarak şarj edilen araç. Batarya bitince benzinle devam eder.' },
  ] },
  yearlyKm: info('Yılda kaç km', 'Bir yılda arabayla toplam ne kadar yol yaptığın. Bilmiyorsan günlük yolunu 365 ile çarp. ' +
    'Örneğin günde 40 km yapıyorsan: 40 × 365 = 14.600, yani yılda yaklaşık 15.000 km.'),
  consumption: info("100 km'de kaç litre yakıyor?", 'Araban 100 km gitmek için kaç litre yakıt harcıyor? Arabanın göstergesinde "ortalama tüketim" diye yazar. ' +
    'Bilmiyorsan hazır gelen değeri bırak.'),
  fuelPrice: info('Yakıt fiyatı', 'Benzinin ya da motorinin litre fiyatı. Hazır gelen rakam İstanbul fiyatıdır. Başka şehirdeysen kendi fiyatını yaz.'),
  phevShare: info('Yolun yüzde kaçı elektrikle', 'Plug-in hibritin yolun ne kadarını elektrikle gittiği. Her gün prize takan için yüksek, nadiren takan için düşüktür.'),
  usage: info('Nerede kullanacaksın', 'Elektrikli araç şehir içinde az, otoyolda daha çok elektrik harcar. Benzinlinin tersidir. ' +
    'Seçtiğine göre tüketim kendiliğinden ayarlanır.'),
  evConsumption: info('Elektrikli arabanın tüketimi', 'Elektrikli araç 100 km gitmek için kaç birim (kWh) elektrik harcıyor? Benzinlideki "litre" gibi düşün. ' +
    'Almayı düşündüğün arabanın bu bilgisini bilmiyorsan hazır değeri bırak.'),
  phevConsumption: info('Elektrikle giderken tüketim', "Plug-in hibrit araban elektrikle giderken 100 km'de kaç birim (kWh) elektrik harcıyor? Bilmiyorsan hazır değeri bırak."),
  homeCharging: info('Evde şarj', 'Evinin otoparkında ya da garajında, kendi elektrik saatine bağlı bir prize arabanı takabiliyorsan "Evet" de. ' +
    'Evde şarj, istasyondan çok daha ucuzdur.'),
  homeShare: info('Evde / istasyonda oranı', 'Şarjın ne kadarını evde, ne kadarını istasyonda yapacağın. Evde şarj çok daha ucuzdur. ' +
    'Evde şarj edemiyorsan çubuğu en sola çek.'),
  homePrice: info('Ev elektriği', 'Evde 1 birim elektriğin fiyatı. Araç şarjı evin elektrik kullanımını çok artırır ve faturan daha pahalı bir tarifeye geçer. ' +
    'Bu yüzden hazır gelen rakam yüksek tarife fiyatıdır.'),
  stationType: info('İstasyonda genelde hangi şarjı kullanacaksın?', 'İstasyonda çoğunlukla hızlı mı yavaş mı şarj edeceğin. Hızlı şarj daha pahalıdır.'),
  stationPrice: info('İstasyon fiyatı', 'İstasyonda 1 birim elektriğin fiyatı. Hazır gelen rakam, şarj firmalarının ortalamasıdır.'),
  maintenance: info('Bakım ve vergiden kazancın', 'Elektrikli araçta yağ değişimi gibi bakımlar yoktur ve vergisi (MTV) daha düşüktür. ' +
    'Bu kutu, yılda bu yüzden cebinde kalan para.'),
  insurance: info('Kasko farkı', 'Yeni ve pahalı bir elektrikli aracın kaskosu, şu anki arabanınkinden yüksektir. Bu kutu, yılda fazladan ödeyeceğin kasko.'),
  evPrice: info('Elektrikli aracın fiyatı', 'Almayı düşündüğün aracın fiyatı.'),
  carSale: info('Şu anki aracının satış değeri', 'Arabanı satarsan eline geçecek para. Emin değilsen ilanlardaki en düşük fiyatı yaz.'),
  installation: info('Ev şarj kurulumu', 'Otoparka şarj hattı çektirmenin masrafı.'),
  carrying: info('Faiz ve değer kaybı oranı', CARRYING_BODY),
  netInvestment: info('Cebinden çıkacak para', 'Yeni arabanın fiyatından eski arabanın satış parasını çıkar, kurulum masrafını ekle. Cebinden fiilen çıkacak para budur.'),
  payback: info('Parası tasarrufla kaç yılda döner', 'Cebinden çıkan para, cebinde kalan parayla kaç yılda geri gelir. Bu süre faizi ve değer kaybını saymaz. ' +
    'Bu yüzden süre makul görünse bile aşağıda zarar çıkabilir.'),
  breakEven: info('Kâra geçmek için cebinden en fazla çıkabilecek para', 'Bu tasarrufla cebinden en fazla bu kadar para çıkarsa değişim kendini öder. Daha fazlası çıkıyorsa zarar edersin.'),
  carryingCost: info('Arabaya bağlanan paranın yıllık kaybı', CARRYING_BODY),
};

const EXPLANATION = [
  ['h', 'Nasıl kullanılır?'],
  ['p', 'Kutularda hazır değerler yazılı gelir. Bunlar ortalama bir sürücüye göredir. Kendi arabanın bilgilerini yaz, bilmediklerini olduğu gibi bırak.'],
  ['p', "Sonra Hesapla'ya bas. Düğme hem sayfanın üstünde hem soruların altında var."],
  ['p', 'Bir kez hesapladıktan sonra tekrar basmana gerek yok. Herhangi bir değeri değiştirdiğinde sonuç kendiliğinden güncellenir.'],
  ['p', 'Bir kutunun ne demek olduğunu bilmiyorsan yanındaki ⓘ işaretine dokun.'],
  ['p', "Hesabını Kaydet'e basarak saklayabilirsin. Kayıtlarım sekmesinden aynı değerlerle tekrar açabilir ya da Paylaş ile arkadaşına gönderebilirsin."],
  ['h', 'Hesap nasıl yapılır?'],
  ['b', 'Hesap üç adımda yapılır. Bir örnekle anlatalım.'],
  ['h', '1. Şu anki arabanın yıllık yakıt parası'],
  ['p', "Arabanın 100 km'de 6 litre benzin yaktığını, benzinin litresinin 75 lira olduğunu düşün."],
  ['p', '100 km için: 6 litre çarpı 75 lira, 450 lira.'],
  ['p', 'Yılda 10.000 km yapıyorsan bu, yüz kere 100 km demek.'],
  ['b', 'Yılda: 100 çarpı 450 lira, 45.000 lira.'],
  ['h', '2. Elektrikli arabanın yıllık şarj parası'],
  ['p', "Elektrikli araba 100 km'de 20 birim elektrik harcasın. Şarj sırasında kaybolan elektrik de buna dahil."],
  ['p', 'Şarjın yarısını evde 5 liradan, yarısını istasyonda 13 liradan yaptığını düşün. Ortalama 9 lira eder.'],
  ['p', '100 km için: 20 çarpı 9 lira, 180 lira.'],
  ['b', 'Yılda: 100 çarpı 180 lira, 18.000 lira.'],
  ['h', '3. Aradaki fark'],
  ['p', 'Yakıt ve şarj farkı: 45.000 eksi 18.000, 27.000 lira.'],
  ['p', 'Bakım ve vergi avantajı ekle: 9.000 lira artı.'],
  ['p', 'Kasko fazlasını çıkar: 18.000 lira eksi.'],
  ['b', 'Yılda cebinde kalan: 18.000 lira. Üstteki büyük rakam budur.'],
  ['h', T.SECTION_PURCHASE],
  ['p', 'Yeni araba 1.700.000 lira. Eski arabanı 1.300.000 liraya satıyorsun. Kurulum 15.000 lira.'],
  ['b', 'Cebinden çıkan para: 415.000 lira.'],
  ['p', 'Bu para yılda 18.000 lira tasarrufla yaklaşık 23 yılda geri gelir.'],
  ['p', 'Ama bu 415.000 lira bankada dursa faiz getirirdi ve yeni araba her yıl değer kaybeder. Bunun yıllık maliyeti yaklaşık 79.000 lira. Büyük tutarlı yatırımlarda bu hesabın yapılması esastır.'],
  ['b', 'Tasarruf 18.000, maliyet 79.000. Bu örnekte elektrikli araba yılda yaklaşık 61.000 liraya mal olur.'],
  ['h', 'Bu ne demek?'],
  ['p', 'Az yol yapan biri için elektrikli araba para kazandırmaz. Çok yol yapan ve evde şarj eden biri için sonuç değişir. Kendi rakamlarını yaz, uygulama senin için hesaplasın.'],
];

/* ================= Harita ve firma uygulamaları (Maps.kt) ================= */

const MAP_QUERY_OVERRIDES = { 'Toger': 'Toger şarj', 'Oto-Jet': 'Otojet' };
const APP_ONLY = {
  'Lumicle': 'Lumicle', 'Otopriz': 'Otopriz', 'Power Şarj': 'Power Şarj', 'Astor Şarj': 'Astor Şarj',
  'EV-Bee': 'EVbee', 'CV Charging': 'CV Charging', 'Oncharge': 'Oncharge', 'Tora Şarj': 'Tora Şarj',
  'Volti': 'Volti Network', 'GIO EV': 'GioEV', 'Elaris': 'Elaris', 'RST Charge Point': 'RST Charge Point',
};
const MAP_AND_APP = new Set(['Toger', 'Voltrun', 'Aksa Şarj', 'Şarjon']);

function isApple() {
  return /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
}
function openUrl(url) { window.location.href = url; }
/** Google Haritalar'da arar. iPhone'da Google Haritalar yüklüyse o açılır, değilse Safari'de açılır. Konumu harita kendisi bulur. */
function openNearbyStations(name) {
  const q = encodeURIComponent(MAP_QUERY_OVERRIDES[name] || name);
  openUrl(`https://www.google.com/maps/search/?api=1&query=${q}`);
}
/** iPhone'da App Store'da, Android'de Google Play'de firmanın uygulamasını arar. */
function openOperatorApp(name) {
  const q = encodeURIComponent(APP_ONLY[name] || name);
  if (isApple()) openUrl(`https://apps.apple.com/tr/iphone/search?term=${q}`);
  else openUrl(`https://play.google.com/store/search?q=${q}&c=apps`);
}

/* ================= Küçük yardımcılar ================= */

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
/** İçeriği boşaltıp yeni parçaları koyar. null olanları atlar. */
function fill(el, ...children) {
  el.replaceChildren();
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
}
const svg = (d, cls) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
};
const ICON = {
  info: 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z',
  place: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
  fuel: 'M19.77,7.23l0.01,-0.01 -3.72,-3.72L15,4.56l2.11,2.11c-0.94,0.36 -1.61,1.26 -1.61,2.33 0,1.38 1.12,2.5 2.5,2.5 0.36,0 0.69,-0.08 1,-0.21v7.21c0,0.55 -0.45,1 -1,1s-1,-0.45 -1,-1L17,14c0,-1.1 -0.9,-2 -2,-2h-1L14,5c0,-1.1 -0.9,-2 -2,-2L6,3c-1.1,0 -2,0.9 -2,2v16h10v-7.5h1.5v5c0,1.38 1.12,2.5 2.5,2.5s2.5,-1.12 2.5,-2.5L20.5,9c0,-0.69 -0.28,-1.32 -0.73,-1.77zM12,10L6,10L6,5h6v5zM18,10c-0.55,0 -1,-0.45 -1,-1s0.45,-1 1,-1 1,0.45 1,1 -0.45,1 -1,1z',
  bolt: 'M13,2 L4,14 H11 L10,22 L20,9 H13 Z',
  settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
  chevron: 'M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z',
  share: 'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z',
  delete: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
};

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

/* ---------- Pencereler ---------- */
const modalRoot = () => document.getElementById('modalRoot');
function closeModal(el) { el.remove(); }
function dialog({ title, body, buttons, stack }) {
  const back = h('div', { class: 'backdrop', role: 'dialog', 'aria-modal': 'true' });
  const box = h('div', { class: 'dialog' },
    title ? h('h2', null, title) : null,
    body,
    h('div', { class: 'buttons' + (stack ? ' stack' : '') },
      buttons.map((b) => h('button', { class: 'btn text', onclick: () => { closeModal(back); b.action && b.action(); } }, b.label))),
  );
  back.append(box);
  back.addEventListener('click', (e) => { if (e.target === back) closeModal(back); });
  modalRoot().append(back);
  return back;
}
function infoDialog(inf) {
  dialog({
    title: inf.title,
    body: h('div', null, inf.items.map((it) => h('div', { class: 'item' }, it.title ? h('h4', null, it.title) : null, h('p', null, it.body)))),
    buttons: [{ label: 'Tamam' }],
  });
}
function infoButton(inf) {
  const b = h('button', { class: 'icon-btn info', 'aria-label': `${inf.title} açıklaması`, onclick: () => infoDialog(inf) });
  b.append(svg(ICON.info));
  return b;
}
function fullPage(title, contentNodes) {
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  const page = h('div', { class: 'page', role: 'dialog', 'aria-modal': 'true' });
  const close = h('button', { class: 'icon-btn', 'aria-label': 'Kapat', onclick: () => { page.remove(); document.body.style.overflow = prevOverflow; } });
  close.append(svg(ICON.close));
  page.append(
    h('div', { class: 'page-head' }, h('h2', null, title), close),
    h('div', { class: 'page-body' }, h('div', { class: 'inner' }, contentNodes)),
  );
  modalRoot().append(page);
}
function signature() {
  return h('div', { class: 'signature' }, h('p', { class: 'bold' }, T.AUTHORITY), h('p', { class: 'small' }, T.DISCLAIMER));
}
function showExplanation() {
  fullPage('Bu rakam nasıl çıktı?', [
    EXPLANATION.map(([k, t]) => k === 'h' ? h('h3', null, t) : h('p', { class: k === 'b' ? 'bold' : null }, t)),
    signature(),
  ]);
}
function showAbout() {
  const link = (prefix, text, url) => h('p', null, prefix, h('a', { href: url, target: url.startsWith('http') ? '_blank' : null, rel: 'noopener' }, text));
  fullPage('Hakkında', [
    h('h3', { style: 'color:inherit;font-size:22px;margin-top:0' }, 'ŞarjHesap'),
    h('p', { class: 'small' }, `Sürüm ${VERSION}`),
    h('p', null, 'Elektrikli araç şarj fiyatlarını karşılaştırır ve elektrikliye geçmenin sana gerçekte ne kazandıracağını hesaplar.'),
    h('h3', { style: 'color:inherit' }, 'Veriler'),
    h('p', null, `Şarj ve akaryakıt fiyatları en son ${prettyDate(DATA.updated)} tarihinde güncellendi. ` +
      `Şarj fiyatları firmaların yayımladığı tarifelerden, akaryakıt fiyatları ${DATA.fuelRegion} pompa fiyatlarından alınır.`),
    h('p', null, 'Kayıtlı hesapların yalnızca bu telefonda, tarayıcının içinde durur. Hiçbir yere gönderilmez.'),
    link('Öneri ve hata bildirimi için: ', T.CONTACT_EMAIL, `mailto:${T.CONTACT_EMAIL}`),
    link('Elektrikli araç haberleri için: ', T.SITE, `https://${T.SITE}`),
    link('Gizlilik politikası: ', T.PRIVACY_PAGE, `https://${T.PRIVACY_PAGE}/`),
    signature(),
  ]);
}

/* ---------- Paylaş ---------- */
async function shareText(text) {
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Hesap kopyalandı. WhatsApp\'ta mesaj kutusuna yapıştırabilirsin.');
  } catch (_) {
    dialog({ title: 'Paylaş', body: h('textarea', { style: 'width:100%;height:200px;font-size:15px' }, text), buttons: [{ label: 'Tamam' }] });
  }
}

/* ================= Veri ================= */

let DATA = null;

function loadCachedPrices() {
  try { const raw = localStorage.getItem(PRICES_KEY); return raw ? parsePrices(JSON.parse(raw)) : null; } catch (_) { return null; }
}
async function fetchPrices() {
  const res = await fetch(REMOTE_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  const parsed = parsePrices(json);
  try { localStorage.setItem(PRICES_KEY, JSON.stringify(json)); } catch (_) { /* yer yoksa önemli değil */ }
  return parsed;
}

/* ---------- Kayıtlı hesaplar (Saved.kt) ---------- */
function loadSaved() {
  try {
    const arr = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((s) => s && s.state && s.name) : [];
  } catch (_) { return []; }
}
function writeSaved(list) {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); }
  catch (_) { toast('Kaydedilemedi. Tarayıcının gizli sekmesinde olabilirsin.'); }
}

function defaultState(d, fuel = 'BENZIN') {
  return {
    fuel, km: '15000', liters: toInput(FUEL[fuel].consumption), carSale: '1300000',
    evSize: 'MEDIUM', usage: 'MIXED', homeCharging: true, evPrice: '1700000',
    detailsOpen: false, fuelPrice: toInput(fuelPriceOf(fuel, d)),
    phevShare: 0.5, phevKwh: '18', kwh: toInput(evKwh('MEDIUM', 'MIXED')),
    homeShare: HOME_SHARE_WITH_HOME, stationDc: true,
    homePrice: toInput(d.homeElectricity), stationPrice: toInput(averageStationPrice(d, true)),
    maintenance: '9000', insurance: '18000', installation: INSTALLATION_DEFAULT,
    carryingPct: toInput(DEFAULT_CARRYING_RATE * 100),
  };
}

function stateResult(s) {
  const isPhev = s.fuel === 'PHEV';
  const k = parseInput(s.km), l = parseInput(s.liters), fp = parseInput(s.fuelPrice), e = parseInput(s.kwh);
  const hp = parseInput(s.homePrice), sp = parseInput(s.stationPrice);
  const pk = isPhev ? parseInput(s.phevKwh) : 0;
  if ([k, l, fp, e, hp, sp, pk].some((v) => v == null)) return null;
  return calculate({
    yearlyKm: k, fuelLitersPer100: l, fuelPrice: fp, evKwhPer100: e, homeShare: s.homeShare, homePrice: hp, stationPrice: sp,
    currentElectricShare: isPhev ? s.phevShare : 0, currentKwhPer100: pk,
    maintenanceTaxSaving: parseInput(s.maintenance) ?? 0, insuranceExtra: parseInput(s.insurance) ?? 0,
  });
}
function statePurchase(s, r) {
  if (!r) return null;
  const ep = parseInput(s.evPrice), cs = parseInput(s.carSale), cr = parseInput(s.carryingPct);
  if (ep == null || cs == null || cr == null) return null;
  return purchase({ evPrice: ep, currentCarSale: cs, installation: parseInput(s.installation) ?? 0, carryingRate: cr / 100 }, r.savingYearly);
}
const purchaseLine = (p) => 'Araba fiyatını da hesaba katınca: ' + (p.netResultYearly >= 0 ? 'kâra geçer' : `yılda ${lira0(-p.netResultYearly)}\u00A0₺ zarar`);
const netInvestmentText = (p) => p.cashFreed ? `Para çıkmıyor, ${lira0(-p.netInvestment)}\u00A0₺ cebinde kalıyor` : `${lira0(p.netInvestment)}\u00A0₺`;
const paybackText = (p, none) => p.paybackImmediate ? 'Hemen' : (p.paybackYears != null ? yearsMonths(p.paybackYears) : none);

function shareTextOf(s, name) {
  const r = stateResult(s);
  if (!r) return 'ŞarjHesap: hesap eksik.';
  const p = statePurchase(s, r);
  const homePct = Math.round(s.homeShare * 100);
  const lines = [
    name ? `ŞarjHesap hesabım: ${name}` : 'ŞarjHesap hesabım', '',
    `Şu anki araç: ${FUEL[s.fuel].label}, yılda ${lira0(parseInput(s.km) ?? 0)} km, 100 km'de ${s.liters} litre`,
    `Elektrikli araç: ${EV_SIZE[s.evSize].label}, 100 km'de ${s.kwh} kWh, şarjın %${homePct}'i evde`, '',
    `Şu anki araban: yılda ${lira0(r.fuelYearly)}\u00A0₺`,
    `Elektrikli araba: yılda ${lira0(r.evYearly)}\u00A0₺`,
    r.savingYearly >= 0 ? `Yılda cebinde kalan: ${lira0(r.savingYearly)}\u00A0₺` : `Elektrikli yılda ${lira0(-r.savingYearly)}\u00A0₺ daha pahalı`,
  ];
  if (p) {
    const pb = paybackText(p, 'dönmez');
    lines.push(`Cebinden çıkacak para: ${netInvestmentText(p)}`,
      'Parası tasarrufla kaç yılda döner: ' + pb.charAt(0).toLocaleLowerCase('tr-TR') + pb.slice(1),
      purchaseLine(p));
  }
  lines.push('', 'ŞarjHesap ile hesaplandı.', location.origin + location.pathname);
  return lines.join('\n');
}

/* ================= Sekme: Şarj fiyatları ================= */

let pricesDc = true;
function renderPrices() {
  const root = document.getElementById('tab-prices');
  const list = withType(DATA, pricesDc);
  const seg = h('div', { class: 'segmented', role: 'tablist' },
    h('button', { class: pricesDc ? 'active' : null, onclick: () => { pricesDc = true; renderPrices(); } }, 'Hızlı şarj (DC)'),
    h('button', { class: !pricesDc ? 'active' : null, onclick: () => { pricesDc = false; renderPrices(); } }, 'Yavaş şarj (AC)'),
  );
  const chip = (label, inf) => { const c = h('button', { class: 'chip', onclick: () => infoDialog(inf) }); c.append(svg(ICON.info), label); return c; };
  const head = h('div', { class: 'prices-head' },
    seg,
    h('p', { class: 'note' }, pricesDc ? 'DC: yolda ve istasyonlarda, 20-40 dakikada doldurur.' : 'AC: AVM, otopark ve işyerlerinde, birkaç saatte doldurur.'),
    h('p', { class: 'note' }, `Son güncelleme: ${prettyDate(DATA.updated)}. ${list.length} firma. Fiyatlar 1 birim (kWh) elektriğin fiyatıdır.`),
    h('div', { class: 'chips' }, chip('DC ve AC nedir?', T.chargeTypes), chip('₺/kWh nedir?', T.perKwh), chip('100 km tutarı nedir?', T.per100)),
    h('p', { class: 'map-hint' }, T.MAP_HINT),
    h('p', { class: 'note' }, T.MAP_HINT_NOTE),
  );
  const ops = h('div', { class: 'op-list' }, list.map(({ op, range }, i) => {
    const cheapest = i === 0;
    const per100 = range.max * TYPICAL_KWH_PER_100 * CHARGING_LOSS;
    const priceText = (range.min === range.max ? num2(range.min) : `${num2(range.min)} – ${num2(range.max)}`) + ' ₺';
    const b = h('button', { class: 'op' + (cheapest ? ' cheapest' : ''), 'aria-label': `${op.name}, ${priceText}. İstasyonları haritada aç`, onclick: () => onOperator(op.name) },
      h('span', { class: 'rank' }, i + 1),
      h('span', { class: 'mid' },
        h('div', { class: 'name' }, op.name),
        h('div', { class: 'per100' }, (cheapest ? 'EN UCUZ · ' : '') + `100 km yaklaşık ${lira0(per100)}\u00A0₺`)),
      h('span', { class: 'price' }, priceText),
    );
    b.append(svg(ICON.place, 'pin'));
    return b;
  }));
  const foot = h('p', { class: 'note', style: 'margin-top:16px' },
    'Bazı firmalarda iki fiyat yazıyor. Bu firmalarda fiyat istasyona ya da kampanyaya göre değişir. ' +
    '100 km tutarı, orta boy bir elektrikli arabaya ve firmanın yüksek fiyatına göre hesaplandı. Sıralama da bu fiyata göre. ' +
    'Şarj etmeden önce fiyatı firmanın kendi uygulamasından kontrol et.');
  fill(root, head, ops, foot);
}
function onOperator(name) {
  if (name in APP_ONLY) {
    dialog({ body: h('p', { style: 'margin:0;font-size:17px' }, T.APP_ONLY_MSG), buttons: [
      { label: 'Vazgeç' }, { label: 'Uygulamayı aç', action: () => openOperatorApp(name) },
    ] });
  } else if (MAP_AND_APP.has(name)) {
    dialog({ body: h('p', { style: 'margin:0;font-size:17px' }, T.MAP_OR_APP_MSG), stack: true, buttons: [
      { label: 'Haritada ara', action: () => openNearbyStations(name) },
      { label: 'Uygulamayı aç', action: () => openOperatorApp(name) },
      { label: 'Vazgeç' },
    ] });
  } else {
    openNearbyStations(name);
  }
}

/* ================= Sekme: Hesap yap ================= */

let S = null;            // ekrandaki değerler
let calculated = false;
let openedId = null;     // açık olan kayıt
let saved = [];
let liveUpdaters = [];   // bir değer değişince yenilenecek parçalar

const openedSaved = () => saved.find((x) => x.id === openedId) || null;

function onCalculate() {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  calculated = true;
  renderCalc();
}

function live() { liveUpdaters.forEach((f) => f()); updateSticky(); }

function section(kind, number, title, sub, iconPath, content, opts = {}) {
  const ic = h('span', { class: 'sec-ic' }); ic.append(svg(iconPath));
  const text = h('span', { style: 'flex:1;min-width:0' }, h('h2', { class: 'sec-title' }, `${number}. ${title}`), h('div', { class: 'sec-sub' }, sub));
  let head;
  if (opts.onToggle) {
    head = h('button', { class: 'sec-head', 'aria-expanded': String(!!opts.open), onclick: opts.onToggle }, ic, text);
    head.append(svg(ICON.chevron, 'chev'));
  } else {
    head = h('div', { class: 'sec-head' }, ic, text);
  }
  return h('div', { class: 'section ' + kind }, head, content);
}
function labelRow(text, inf, strong) {
  return h('div', { class: 'label' + (strong ? ' strong' : '') }, h('span', null, text), inf ? infoButton(inf) : null);
}
function chipsOf(entries, isActive, onPick) {
  return h('div', { class: 'chips' }, entries.map(([key, label]) =>
    h('button', { class: 'chip' + (isActive(key) ? ' active' : ''), 'aria-pressed': String(isActive(key)), onclick: () => onPick(key) }, label)));
}
function segmentOf(entries, isActive, onPick) {
  return h('div', { class: 'segmented' }, entries.map(([key, label]) =>
    h('button', { class: isActive(key) ? 'active' : null, 'aria-pressed': String(isActive(key)), onclick: () => onPick(key) }, label)));
}
/** Sayı kutusu. hint bir fonksiyon olabilir (değere göre değişen ipucu). */
function numberField(key, unit, { label, hint, info: inf } = {}) {
  const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'next', value: S[key], 'aria-label': label || unit });
  const wrap = h('div', { class: 'input-wrap' }, input, h('span', { class: 'unit' }, unit), inf ? infoButton(inf) : null);
  const hintEl = h('div', { class: 'hint' });
  const refresh = () => {
    const invalid = S[key].trim() !== '' && parseInput(S[key]) == null;
    wrap.classList.toggle('invalid', invalid);
    const ht = invalid ? 'Geçerli bir sayı gir' : (typeof hint === 'function' ? hint() : hint);
    hintEl.textContent = ht || '';
    hintEl.hidden = !ht;
    hintEl.classList.toggle('err', invalid);
  };
  input.addEventListener('input', () => {
    const clean = input.value.replace(/[^0-9.,]/g, '');
    if (clean !== input.value) input.value = clean;
    S[key] = clean;
    live();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const all = [...document.querySelectorAll('#tab-calc input[type=text]')];
      const next = all[all.indexOf(input) + 1];
      if (next) next.focus(); else input.blur();
    }
  });
  liveUpdaters.push(refresh);
  refresh();
  return h('div', { class: 'field' }, label ? h('div', { class: 'flabel' }, label) : null, wrap, hintEl);
}
function questionField(question, key, unit, opts = {}) {
  return h('div', { class: 'field' }, labelRow(question, opts.info, true), numberField(key, unit, { hint: opts.hint }));
}
function slider(key, labelFn, inf) {
  const lab = h('span');
  const row = h('div', { class: 'label' }, lab, infoButton(inf));
  const input = h('input', { type: 'range', min: '0', max: '1', step: '0.1', value: String(S[key]), 'aria-label': inf.title });
  const set = () => { lab.textContent = labelFn(Math.round(S[key] * 100)); };
  input.addEventListener('input', () => { S[key] = Math.round(Number(input.value) * 10) / 10; set(); live(); });
  set();
  return [row, input];
}
const note = (t) => h('p', { class: 'note' }, t);
const subHeading = (t) => h('h3', { class: 'sub-heading' }, t);

function renderCalc() {
  liveUpdaters = [];
  const root = document.getElementById('tab-calc');
  const isPhev = S.fuel === 'PHEV';

  const card = h('div', { class: 'result-card', id: 'resultCard' });
  liveUpdaters.push(() => fillResultCard(card));

  // 1. Şu an kullandığın araba
  const sec1 = section('cur', 1, T.SECTION_CURRENT, T.SECTION_CURRENT_SUB, ICON.fuel, [
    labelRow(T.Q_FUEL, T.fuelTypes, true),
    chipsOf(Object.entries(FUEL).map(([k, v]) => [k, v.label]), (k) => S.fuel === k, (k) => {
      S.fuel = k; S.liters = toInput(FUEL[k].consumption); S.fuelPrice = toInput(fuelPriceOf(k, DATA)); renderCalc();
    }),
    questionField(T.Q_KM, 'km', 'km', { info: T.yearlyKm }),
    questionField(isPhev ? 'Benzinle giderken tüketim' : T.Q_CONSUMPTION, 'liters', 'litre / 100 km', {
      info: T.consumption,
      hint: S.fuel === 'PHEV' ? 'Batarya bitince, genelde 5,5-7' : S.fuel === 'HIBRIT' ? "Hibrit arabalar 100 km'de genelde 4-5 litre yakar." : null,
    }),
    questionField(T.Q_SALE, 'carSale', '₺', { info: T.carSale, hint: () => moneyHint(S.carSale) || 'Emin değilsen ilanlardaki en düşük fiyatı yaz' }),
  ]);

  // 2. Almayı düşündüğün elektrikli araba
  const sec2 = section('ev', 2, T.SECTION_EV, T.SECTION_EV_SUB, ICON.bolt, [
    labelRow(T.Q_SIZE, null, true),
    chipsOf(Object.entries(EV_SIZE).map(([k, v]) => [k, v.label]), (k) => S.evSize === k, (k) => {
      S.evSize = k; S.kwh = toInput(evKwh(k, S.usage)); renderCalc();
    }),
    labelRow(T.Q_USAGE, T.usage, true),
    chipsOf(Object.entries(USAGE).map(([k, v]) => [k, v.label]), (k) => S.usage === k, (k) => {
      S.usage = k; S.kwh = toInput(evKwh(S.evSize, k)); renderCalc();
    }),
    labelRow(T.Q_HOME, T.homeCharging, true),
    segmentOf([[true, 'Evet'], [false, 'Hayır']], (k) => S.homeCharging === k, (yes) => {
      S.homeCharging = yes; S.homeShare = yes ? HOME_SHARE_WITH_HOME : 0; S.installation = yes ? INSTALLATION_DEFAULT : '0'; renderCalc();
    }),
    questionField(T.Q_PRICE, 'evPrice', '₺', { info: T.evPrice, hint: () => moneyHint(S.evPrice) }),
  ]);

  // Hesapla düğmesi ya da satın alma ayrıntıları
  const middle = h('div');
  if (!calculated) {
    middle.append(h('button', { class: 'btn big', onclick: onCalculate }, 'Hesapla'));
  } else {
    liveUpdaters.push(() => fillPurchaseDetails(middle));
  }

  // 3. Ayrıntılar
  const details = [];
  if (S.detailsOpen) {
    details.push(subHeading(T.SUB_CURRENT));
    if (isPhev) {
      details.push(...slider('phevShare', (p) => `Yolun %${p}'i elektrikle, %${100 - p}'i benzinle`, T.phevShare));
      details.push(note('Her gün prize takıp kısa yol yapan biri için %70-80, nadiren takan biri için %10-20 gerçekçidir.'));
      details.push(numberField('phevKwh', 'kWh / 100 km', { label: 'Elektrikle giderken tüketim', hint: 'Plug-in hibritlerde genelde 17-22', info: T.phevConsumption }));
    }
    details.push(numberField('fuelPrice', '₺ / litre', {
      label: `${FUEL[S.fuel].fuelName} fiyatı`, hint: `Hazır gelen fiyat: ${DATA.fuelRegion}, ${prettyDate(DATA.updated)}`, info: T.fuelPrice,
    }));
    if (isPhev) details.push(note('Plug-in hibritin elektrik masrafı, aşağıdaki ev ve istasyon fiyatlarıyla hesaplanır.'));

    details.push(subHeading(T.SUB_EV));
    details.push(numberField('kwh', 'kWh / 100 km', { label: 'Elektrikli arabanın tüketimi', info: T.evConsumption }));
    details.push(note('Kışın daha çok elektrik harcar. Otoyolda bir şarjla gidebileceğin yol, satıcının söylediğinin üçte ikisine kadar düşebilir.'));
    details.push(...slider('homeShare', (p) => `Şarjın %${p}'i evde, %${100 - p}'i istasyonda`, T.homeShare));
    details.push(note('Evinde ya da sitende kendi elektrik saatinden şarj edemiyorsan çubuğu en sola çek.'));
    details.push(numberField('homePrice', '₺ / kWh', { label: 'Ev elektriği', hint: 'Yüksek tüketim fiyatı, vergiler dahil', info: T.homePrice }));
    details.push(labelRow('İstasyonda genelde hangi şarjı kullanacaksın?', T.stationType));
    details.push(segmentOf([[true, 'Hızlı (DC)'], [false, 'Yavaş (AC)']], (k) => S.stationDc === k, (isDc) => {
      S.stationDc = isDc; S.stationPrice = toInput(averageStationPrice(DATA, isDc)); renderCalc();
    }));
    details.push(numberField('stationPrice', '₺ / kWh', {
      label: 'İstasyon fiyatı', hint: `Hazır gelen fiyat: ${withType(DATA, S.stationDc).length} firmanın ortalaması`, info: T.stationPrice,
    }));

    details.push(subHeading(T.SECTION_OTHER));
    details.push(numberField('maintenance', '₺ / yıl', { label: 'Bakım ve vergiden kazancın', hint: 'Elektrikli aracın bakımı ve vergisi daha düşüktür', info: T.maintenance }));
    details.push(numberField('insurance', '₺ / yıl', { label: 'Kasko farkı', hint: 'Elektrikli aracın kaskosu ne kadar fazla? Genelde 18.000-40.000 lira', info: T.insurance }));
    details.push(note('Kesin rakam için sigortacından iki aracın kasko teklifini al. Teklifte sel ve su baskınının bataryayı kapsadığından emin ol.'));

    details.push(subHeading(T.SECTION_PURCHASE));
    details.push(numberField('installation', '₺', { label: 'Ev şarj kurulumu', hint: 'Basit şarj prizi 8.000-15.000 lira, duvara asılan şarj cihazı 30.000-40.000 lira', info: T.installation }));
    details.push(numberField('carryingPct', '%', { label: 'Faiz ve değer kaybı oranı', hint: T.CARRYING_HINT, info: T.carrying }));
  }
  const sec3 = section('oth', 3, T.SECTION_DETAILS, T.SECTION_DETAILS_SUB, ICON.settings, details, {
    open: S.detailsOpen, onToggle: () => { S.detailsOpen = !S.detailsOpen; renderCalc(); },
  });

  const tips = h('div', { class: 'tips' },
    h('h3', null, 'İpuçları'),
    note('• Aracını takasa verme, ayrı sat. Bayiler takasta genelde %10 civarı düşük fiyat verir.'),
    note('• Evde birden fazla araç varsa elektrikliyi en çok km yapan kişi kullanmalı. Tasarruf km ile büyür.'),
    note('• Kampanya bitiş tarihlerini takip et. Kampanyalı fiyat cebinden çıkacak parayı azaltır.'),
  );
  const last = note(`Şarj ederken elektriğin bir kısmı boşa gider. Hesaba bunun için %${Math.round((CHARGING_LOSS - 1) * 100)} eklendi. ` +
    'Bütün rakamlar bugünkü fiyatlarla hesaplandı. Bu hesap yatırım tavsiyesi değildir.');

  fill(root, card, h('div', { class: 'calc-body' }, sec1, sec2, middle, sec3, tips, last));
  live();
}

function fillResultCard(card) {
  const opened = openedSaved();
  const savedName = opened ? opened.name : null;
  if (!calculated) {
    fill(card, 
      h('div', { class: 'lead' }, T.EMPTY_CARD),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn', onclick: onCalculate }, 'Hesapla'),
        h('span', { style: 'flex:1' }),
        h('button', { class: 'btn text', onclick: showExplanation }, 'Nasıl kullanılır?')),
    );
    return;
  }
  const r = stateResult(S);
  if (!r) { fill(card, h('div', { class: 'lead' }, 'Hesap için tüm kutuları doldur.')); return; }
  const p = statePurchase(S, r);
  const saving = r.savingYearly, positive = saving >= 0;
  const costCol = (title, yearly, per100) => h('div', null,
    h('div', { class: 't' }, title), h('div', { class: 'y' }, `yılda ${lira0(yearly)}\u00A0₺`), h('div', { class: 'p' }, `100 km: ${lira0(per100)}\u00A0₺`));
  fill(card, 
    savedName ? h('div', { class: 'saved-name' }, `Kayıtlı hesap: ${savedName}`) : null,
    h('div', null, positive ? 'Elektrikliyle yılda cebinde kalan para' : 'Elektrikli yılda daha pahalı'),
    h('div', { class: 'row' },
      h('div', { class: 'big-num ' + (positive ? 'good' : 'bad') }, `${lira0(Math.abs(saving))}\u00A0₺`),
      h('button', { class: 'btn text explain', onclick: showExplanation }, 'Bu rakam', h('br'), 'nasıl çıktı?')),
    positive ? h('div', null, `Ayda yaklaşık ${lira0(r.savingMonthly)}\u00A0₺, 5 yılda yaklaşık ${lira0(r.saving5Years)}\u00A0₺`) : null,
    h('div', { class: 'cost-cols' }, costCol('Şu anki araban', r.fuelYearly, r.fuelPer100), costCol('Elektrikli araba', r.evYearly, r.evPer100)),
    (r.maintenanceTaxSaving !== 0 || r.insuranceExtra !== 0)
      ? h('div', { class: 'small', style: 'color:inherit;margin-top:6px' }, `Bakım ve vergiden ${lira0(r.maintenanceTaxSaving)}\u00A0₺ kazanç, kaskoya ${lira0(r.insuranceExtra)}\u00A0₺ fazla`)
      : null,
    p ? h('div', { class: 'purchase-line ' + (p.netResultYearly >= 0 ? 'good' : 'bad') }, purchaseLine(p)) : null,
    h('div', { class: 'live' }, T.LIVE_UPDATE),
    h('div', { class: 'actions' },
      h('button', { class: 'btn outline', onclick: () => saveDialog(savedName || '') }, 'Kaydet'),
      h('button', { class: 'btn outline', onclick: () => shareText(shareTextOf(S, savedName)) }, 'Paylaş'),
      opened ? h('button', { class: 'btn outline', onclick: resetCalc }, 'Yeni hesap') : null),
  );
}

function fillPurchaseDetails(box) {
  const r = stateResult(S);
  const p = statePurchase(S, r);
  if (!p) { fill(box); return; }
  const ok = p.netResultYearly >= 0;
  const row = (inf, value) => h('div', { class: 'drow' }, h('span', { class: 'dl' }, inf.title), h('span', { class: 'dv' }, value), infoButton(inf));
  fill(box, h('div', { class: 'purchase-details ' + (ok ? 'ok' : 'badc') },
    row(T.netInvestment, netInvestmentText(p)),
    row(T.payback, paybackText(p, 'Dönmez')),
    row(T.breakEven, p.breakEvenInvestment != null ? `${lira0(p.breakEvenInvestment)}\u00A0₺` : 'Sınır yok'),
    row(T.carryingCost, `${lira0(p.carryingCostYearly)}\u00A0₺`),
    h('hr'),
    h('div', { class: 'verdict ' + (ok ? 'good' : 'bad') }, ok
      ? `Kâra geçer: yılda yaklaşık ${lira0(p.netResultYearly)}\u00A0₺ net kazanç`
      : `Yılda yaklaşık ${lira0(Math.abs(p.netResultYearly))}\u00A0₺ zararına (ayda yaklaşık ${lira0(Math.abs(p.netResultYearly) / 12)}\u00A0₺)`),
    h('div', { class: 'vsub' }, ok
      ? 'Bu değişim sana para kazandırır.'
      : 'Bu değişim sana para kazandırmıyor. Elektrikliyi rahatlığı ve sessizliği için istiyorsan, bu para o rahatlığa ödediğin bedeldir.'),
  ));
}

/* Kart ekrandan çıkınca üstte ince özet şerit. Dokununca karta döner. */
function updateSticky() {
  const st = document.getElementById('sticky');
  const card = document.getElementById('resultCard');
  if (currentTab !== 'calc' || !calculated || !card) { st.hidden = true; return; }
  const r = stateResult(S);
  const top = document.querySelector('.topbar').getBoundingClientRect().bottom;
  if (!r || card.getBoundingClientRect().bottom > top) { st.hidden = true; return; }
  const p = statePurchase(S, r);
  const s = r.savingYearly;
  fill(st, 
    h('span', { class: 'bold ' + (s >= 0 ? 'good' : 'bad') }, s >= 0 ? `Cebinde kalan ${lira0(s)}\u00A0₺.` : `Elektrikli yılda ${lira0(Math.abs(s))}\u00A0₺ daha pahalı.`),
    p ? ' ' : null,
    p ? h('span', { class: 'bold ' + (p.netResultYearly >= 0 ? 'good' : 'bad') },
      p.netResultYearly >= 0 ? 'Araba fiyatıyla kâra geçer.' : `Araba fiyatıyla yılda ${lira0(Math.abs(p.netResultYearly))}\u00A0₺ zarar.`) : null,
  );
  st.hidden = false;
}

function saveDialog(initialName) {
  const input = h('input', { type: 'text', maxlength: '40', value: initialName, placeholder: 'Örneğin: Yeni araba hesabım', 'aria-label': 'Ad' });
  dialog({
    title: 'Hesabı kaydet',
    body: h('div', null, h('p', { style: 'margin:0' }, 'Bu hesaba bir ad ver. Sonra Kayıtlarım sekmesinden aynı değerlerle tekrar açabilirsin.'), input),
    buttons: [
      { label: 'Vazgeç' },
      { label: 'Kaydet', action: () => {
        const name = input.value.trim() || 'Hesabım';
        const existing = saved.find((x) => x.name === name);
        const item = { id: existing ? existing.id : Date.now(), name, createdAt: todayIso(), state: { ...S } };
        saved = [item, ...saved.filter((x) => x.id !== item.id)];
        writeSaved(saved);
        openedId = item.id;
        renderCalc();
        renderSaved();
        toast('Kaydedildi. Kayıtlarım sekmesinden açabilirsin.');
      } },
    ],
  });
  setTimeout(() => input.focus(), 50);
}

function resetCalc() {
  openedId = null;
  calculated = false;
  S = defaultState(DATA);
  renderCalc();
  window.scrollTo(0, 0);
}

/* ================= Sekme: Kayıtlarım ================= */

function renderSaved() {
  const root = document.getElementById('tab-saved');
  if (!saved.length) {
    fill(root, h('div', { class: 'empty' }, 'Henüz kayıtlı hesabın yok.', h('br'), h('br'), "Hesap yaptıktan sonra Kaydet'e bas, burada görünür."));
    return;
  }
  fill(root, 
    h('p', { class: 'muted', style: 'margin:0' }, 'Bir hesaba dokununca aynı değerlerle açılır.'),
    h('p', { class: 'note', style: 'margin-top:4px' }, 'Kayıtların yalnızca bu telefonda, bu tarayıcıda durur.'),
    h('div', { class: 'saved-list' }, saved.map((s) => {
      const r = stateResult(s.state);
      const p = statePurchase(s.state, r);
      const km = parseInput(s.state.km);
      const shareBtn = h('button', { class: 'icon-btn', 'aria-label': 'Paylaş', onclick: () => shareText(shareTextOf(s.state, s.name)) });
      shareBtn.append(svg(ICON.share));
      const delBtn = h('button', { class: 'icon-btn del', 'aria-label': 'Sil', onclick: () => dialog({
        title: 'Silinsin mi?',
        body: h('p', { style: 'margin:0' }, `"${s.name}" hesabı silinecek. Bu işlem geri alınamaz.`),
        buttons: [{ label: 'Vazgeç' }, { label: 'Sil', action: () => {
          saved = saved.filter((x) => x.id !== s.id);
          writeSaved(saved);
          if (openedId === s.id) { openedId = null; renderCalc(); }
          renderSaved();
        } }],
      }) });
      delBtn.append(svg(ICON.delete));
      return h('div', { class: 'saved-item' },
        h('div', { class: 'mid', role: 'button', tabindex: '0', onclick: () => openSaved(s) },
          h('div', { class: 'name' }, s.name),
          h('div', { class: 'small' }, `${prettyDate(s.createdAt)} · ${FUEL[s.state.fuel] ? FUEL[s.state.fuel].label : ''}` + (km != null ? ` · yılda ${lira0(km)} km` : '')),
          r ? h('div', { class: 'bold ' + (r.savingYearly >= 0 ? 'good' : 'bad'), style: 'font-size:15px' },
            r.savingYearly >= 0 ? `Yılda cebinde kalan: ${lira0(r.savingYearly)}\u00A0₺` : `Elektrikli yılda ${lira0(Math.abs(r.savingYearly))}\u00A0₺ daha pahalı`) : null,
          p ? h('div', { class: 'small ' + (p.netResultYearly >= 0 ? 'good' : 'bad') }, purchaseLine(p)) : null,
        ),
        shareBtn, delBtn);
    })),
  );
}
function openSaved(s) {
  openedId = s.id;
  S = { ...defaultState(DATA), ...s.state };
  calculated = true;
  renderCalc();
  switchTab('calc', true);
}

/* ================= Sekmeler ve açılış ================= */

let currentTab = 'prices';
const scrollByTab = {};
function switchTab(name, toTop) {
  scrollByTab[currentTab] = window.scrollY;
  currentTab = name;
  for (const t of ['prices', 'calc', 'saved']) document.getElementById('tab-' + t).hidden = t !== name;
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  window.scrollTo(0, toTop ? 0 : (scrollByTab[name] || 0));
  updateSticky();
}

function setupInstallTip() {
  const standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  let closed = false;
  try { closed = localStorage.getItem(TIP_KEY) === '1'; } catch (_) { /* yok say */ }
  const tip = document.getElementById('installTip');
  if (ios && !standalone && !closed) tip.hidden = false;
  document.getElementById('installClose').addEventListener('click', () => {
    tip.hidden = true;
    try { localStorage.setItem(TIP_KEY, '1'); } catch (_) { /* yok say */ }
  });
}

function renderAll() {
  renderPrices();
  renderCalc();
  renderSaved();
}

async function start() {
  document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  document.getElementById('aboutBtn').addEventListener('click', () => DATA && showAbout());
  window.addEventListener('scroll', updateSticky, { passive: true });
  document.getElementById('sticky').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  setupInstallTip();
  saved = loadSaved();

  DATA = loadCachedPrices();
  if (DATA) {
    S = defaultState(DATA);
    renderAll();
  } else {
    fill(document.getElementById('tab-prices'), h('p', { class: 'muted' }, 'Fiyatlar yükleniyor…'));
  }
  try {
    const fresh = await fetchPrices();
    const isNewer = !DATA || fresh.updated > DATA.updated;
    if (isNewer) {
      const untouched = !calculated && !openedId;
      DATA = fresh;
      if (untouched || !S) S = defaultState(DATA);
      renderAll();
    }
  } catch (_) {
    if (!DATA) {
      fill(document.getElementById('tab-prices'), 
        h('p', null, 'Fiyatlar indirilemedi. İnternet bağlantını kontrol edip sayfayı yenile.'),
        h('button', { class: 'btn', onclick: () => location.reload() }, 'Yenile'));
    }
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
start();
