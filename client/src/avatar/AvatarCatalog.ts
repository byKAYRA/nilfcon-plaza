import type { AvatarConfig, PetType } from '@nilfcon/shared';

export interface NamedOption {
  id: number;
  label: string;
}

export interface ColorOption {
  label: string;
  value: string;
}

export interface PetOption {
  id: PetType;
  label: string;
  description: string;
  defaultName: string;
  color: string;
}

export const SKIN_TONES: ColorOption[] = [
  { label: 'Fildişi', value: '#FCE0CC' },
  { label: 'Açık Buğday', value: '#F5D0B5' },
  { label: 'Sıcak Buğday', value: '#F1C7A3' },
  { label: 'Altın Ten', value: '#E4B082' },
  { label: 'Bal Rengi', value: '#D29568' },
  { label: 'Karamel', value: '#B8774C' },
  { label: 'Bronz', value: '#945B38' },
  { label: 'Koyu Kahve', value: '#6A3F26' },
];

export const HAIR_STYLES: NamedOption[] = [
  { id: 0, label: 'Kısacık (Tıraşlı)' },
  { id: 1, label: 'Dağınık Kısa' },
  { id: 2, label: 'Klasik Yandan' },
  { id: 3, label: 'Kıvırcık Bulut' },
  { id: 4, label: 'Omuzda Küt' },
  { id: 5, label: 'Uzun Dalgalı' },
  { id: 6, label: 'At Kuyruğu' },
  { id: 7, label: 'Çift Topuz' },
  { id: 8, label: 'Yüksek Topuz' },
  { id: 9, label: 'Kâküllü Bob' },
  { id: 10, label: 'Süper Dikenli' },
  { id: 11, label: 'Örgülü İkili' },
  { id: 12, label: 'Afro Hacimli' },
  { id: 13, label: 'Geriye Taranmış' },
  { id: 14, label: 'Kışlık Dalga' },
  { id: 15, label: 'Saçsız (Parlak)' },
];

export const HAIR_COLORS: ColorOption[] = [
  { label: 'Kuzgun Siyahı', value: '#1B191B' },
  { label: 'Koyu Kestane', value: '#2B1F1A' },
  { label: 'Çikolata', value: '#4A3123' },
  { label: 'Fındık', value: '#6F4A32' },
  { label: 'Karamel Kumral', value: '#9E6E47' },
  { label: 'Bal Sarısı', value: '#CFA562' },
  { label: 'Platin Sarı', value: '#EAE0C8' },
  { label: 'Kızıl Bakır', value: '#A8442A' },
  { label: 'Bordo Şarap', value: '#6E2630' },
  { label: 'Gümüş Gri', value: '#8E949C' },
  { label: 'Çam Yeşili', value: '#2F5E4E' },
  { label: 'Gece Mavisi', value: '#2E456B' },
];

export const EYE_STYLES: NamedOption[] = [
  { id: 0, label: 'Klasik Işıltılı' },
  { id: 1, label: 'Mutlu Yay' },
  { id: 2, label: 'Kocaman Chibi' },
  { id: 3, label: 'Hafif Uykulu' },
  { id: 4, label: 'Göz Kırpan' },
  { id: 5, label: 'Yıldızlı' },
  { id: 6, label: 'Keskin Bakış' },
  { id: 7, label: 'Sevimli Nokta' },
];

export const EYE_COLORS: ColorOption[] = [
  { label: 'Koyu Kahve', value: '#3B2820' },
  { label: 'Ela', value: '#6B5130' },
  { label: 'Kehribar', value: '#A46F2D' },
  { label: 'Zümrüt', value: '#2D6B53' },
  { label: 'Buz Mavisi', value: '#4B82A8' },
  { label: 'Koyu Mavi', value: '#294366' },
  { label: 'Menekşe', value: '#664B8A' },
  { label: 'Antrasit', value: '#252A30' },
];

export const EYEBROW_STYLES: NamedOption[] = [
  { id: 0, label: 'Doğal Yumuşak' },
  { id: 1, label: 'Kalın Kavisli' },
  { id: 2, label: 'İnce Zarif' },
  { id: 3, label: 'Neşeli Yüksek' },
  { id: 4, label: 'Kararlı Çatık' },
  { id: 5, label: 'Gizli (Minimal)' },
];

export const BEARD_STYLES: NamedOption[] = [
  { id: 0, label: 'Sakalsız' },
  { id: 1, label: 'Kirli Sakal' },
  { id: 2, label: 'Pala Bıyık' },
  { id: 3, label: 'Keçi Sakal' },
  { id: 4, label: 'Dolgun Sakal' },
  { id: 5, label: 'Noel Baba Sakalı' },
];

export const GLASSES_STYLES: NamedOption[] = [
  { id: 0, label: 'Gözlüksüz' },
  { id: 1, label: 'Yuvarlak Tel' },
  { id: 2, label: 'Kare Kemik' },
  { id: 3, label: 'Güneş Gözlüğü' },
  { id: 4, label: 'Kayak Gözlüğü' },
  { id: 5, label: 'Kalp Çerçeve' },
  { id: 6, label: 'Monokl (Altın)' },
  { id: 7, label: 'Şaşı Googly Gözler' },
  { id: 8, label: 'Piksel Thug-Life' },
  { id: 9, label: '2027 Parti Gözlüğü' },
];

export const HAT_STYLES: NamedOption[] = [
  { id: 0, label: 'Şapkasız' },
  { id: 1, label: 'Klasik Bere' },
  { id: 2, label: 'Noel Şapkası' },
  { id: 3, label: 'Kasket' },
  { id: 4, label: 'Altın Taç' },
  { id: 5, label: 'Kışlık Kulaklık' },
  { id: 6, label: 'Sarı Baret' },
  { id: 7, label: 'Fötr Şapka' },
  { id: 8, label: 'Bandana' },
  { id: 9, label: 'Penguen Bere' },
  { id: 10, label: 'Geyik Boynuzu' },
  { id: 11, label: 'Ponponlu Bere' },
  { id: 12, label: 'Kar Gözlüklü Bere' },
  { id: 13, label: 'Kulaklı Kalpak' },
  { id: 14, label: 'Yılbaşı Çanı Tacı' },
  { id: 15, label: 'Silindir Şapka' },
  { id: 16, label: 'Sahanda Yumurta' },
  { id: 17, label: 'Tuvalet Kağıdı' },
  { id: 18, label: 'Trafik Konisi' },
  { id: 19, label: 'Kafada Filiz' },
  { id: 20, label: 'Peynir Dilimi' },
  { id: 21, label: 'Mini UFO Anteni' },
  { id: 22, label: 'Muz Kabuğu' },
  { id: 23, label: 'Peynirli Tost / Döner Külahı' },
];

export const HAT_COLORS: ColorOption[] = [
  { label: 'Kızıl', value: '#C24136' },
  { label: 'Çam Yeşili', value: '#2D5447' },
  { label: 'Koyu Lacivert', value: '#22334A' },
  { label: 'Hardal Altın', value: '#D4A259' },
  { label: 'Krem Kar', value: '#F0EBE1' },
  { label: 'Kömür Siyahı', value: '#23272D' },
  { label: 'Bordo', value: '#6E2630' },
  { label: 'Terrakota', value: '#C95A3A' },
  { label: 'Buz Mavisi', value: '#7FB7BE' },
  { label: 'Lavanta', value: '#8872A8' },
  { label: 'Kestane', value: '#5C3A28' },
  { label: 'Gül Kurusu', value: '#C4777E' },
];

export const TOP_STYLES: NamedOption[] = [
  { id: 0, label: 'Şişme Mont' },
  { id: 1, label: 'Örgü Kazak' },
  { id: 2, label: 'Hoodie (Kapüşonlu)' },
  { id: 3, label: 'Uzun Kaban' },
  { id: 4, label: 'Kışlık Pijama' },
  { id: 5, label: 'Şişme Yelek' },
  { id: 6, label: 'Deri Ceket' },
  { id: 7, label: 'Sweatshirt' },
  { id: 8, label: 'Peluş Polar' },
  { id: 9, label: 'Kar Montu' },
  { id: 10, label: 'Ekose Gömlek' },
  { id: 11, label: 'Kadife Ceket' },
  { id: 12, label: 'Kışlık Tulum' },
  { id: 13, label: 'Yılbaşı Kazağı' },
];

export const TOP_COLORS: ColorOption[] = [
  { label: 'Çam Yeşili', value: '#2D5447' },
  { label: 'NilfCon Kırmızısı', value: '#C24136' },
  { label: 'Gece Laciverti', value: '#23344A' },
  { label: 'Krem Yün', value: '#EAE2D2' },
  { label: 'Antrasit', value: '#2F343B' },
  { label: 'Hardal', value: '#C9973E' },
  { label: 'Terrakota', value: '#C95A3A' },
  { label: 'Bordo', value: '#6E2630' },
  { label: 'Buz Mavisi', value: '#5D8DA8' },
  { label: 'Kestane', value: '#63412B' },
  { label: 'Zeytin', value: '#59633B' },
  { label: 'Mürdüm', value: '#573759' },
  { label: 'Gül Kurusu', value: '#B86A75' },
  { label: 'Taş Grisi', value: '#7A8087' },
];

export const BOTTOM_STYLES: NamedOption[] = [
  { id: 0, label: 'Kışlık Pantolon' },
  { id: 1, label: 'Kot Pantolon' },
  { id: 2, label: 'Kar Pantolonu' },
  { id: 3, label: 'Eşofman Altı' },
  { id: 4, label: 'Ekose Pantolon' },
  { id: 5, label: 'Pileli Etek' },
  { id: 6, label: 'Kargo Pantolon' },
  { id: 7, label: 'Kadife Pantolon' },
  { id: 8, label: 'Pijama Altı' },
  { id: 9, label: 'Kısa Şort & Çorap' },
];

export const BOTTOM_COLORS: ColorOption[] = [
  { label: 'Kömür', value: '#252B34' },
  { label: 'Koyu Kot', value: '#2B425E' },
  { label: 'Açık Kot', value: '#5E80A3' },
  { label: 'Haki', value: '#4F5740' },
  { label: 'Kestane', value: '#4E3629' },
  { label: 'Krem', value: '#DED5C5' },
  { label: 'Bordo', value: '#5E242B' },
  { label: 'Gri', value: '#5B626A' },
  { label: 'Çam Yeşili', value: '#2A473E' },
  { label: 'Hardal', value: '#9C7338' },
];

export const SHOE_COLORS: ColorOption[] = [
  { label: 'Koyu Deri', value: '#4A3121' },
  { label: 'Siyah Bot', value: '#1F2328' },
  { label: 'Taba Süet', value: '#9C6238' },
  { label: 'Kızıl Bot', value: '#8C322A' },
  { label: 'Krem Kar Botu', value: '#E4DCD0' },
  { label: 'Çam Yeşili', value: '#2D5447' },
  { label: 'Lacivert', value: '#26384F' },
  { label: 'Hardal', value: '#B58536' },
];

export const SCARF_STYLES: NamedOption[] = [
  { id: 0, label: 'Atkısız' },
  { id: 1, label: 'Klasik Örgü' },
  { id: 2, label: 'Uzun Püsküllü' },
  { id: 3, label: 'Boyunluk (Snood)' },
  { id: 4, label: 'Ekose Atkı' },
  { id: 5, label: 'Kürk Yaka' },
  { id: 6, label: 'Papyon & Fular' },
];

export const SCARF_COLORS: ColorOption[] = [
  { label: 'Altın', value: '#D4A259' },
  { label: 'Kızıl', value: '#C24136' },
  { label: 'Krem', value: '#F0EBE1' },
  { label: 'Çam Yeşili', value: '#2D5447' },
  { label: 'Lacivert', value: '#23364D' },
  { label: 'Bordo', value: '#6E2630' },
  { label: 'Buz Mavisi', value: '#7FB7BE' },
  { label: 'Terrakota', value: '#C95A3A' },
  { label: 'Antrasit', value: '#383E46' },
  { label: 'Mürdüm', value: '#634169' },
];

export const BACK_ACCESSORIES: NamedOption[] = [
  { id: 0, label: 'Yok' },
  { id: 1, label: 'Sırt Çantası' },
  { id: 2, label: 'Melek Kanadı' },
  { id: 3, label: 'Kış Kaydırağı' },
  { id: 4, label: 'Gitar Çantası' },
  { id: 5, label: 'Kraliyet Pelerini' },
  { id: 6, label: 'Hediye Çuvalı' },
  { id: 7, label: 'Mini Jet Çantası' },
  { id: 8, label: 'Fenerli Kamp Çantası' },
  { id: 9, label: 'Mini İkiz Chibi' },
  { id: 10, label: 'Çaydanlık Jetpack' },
  { id: 11, label: 'Dev Kardan Adam Çantası' },
];

export const PET_OPTIONS: PetOption[] = [
  {
    id: 'none',
    label: 'Yok',
    description: 'Meydanda tek başına dolaş.',
    defaultName: '',
    color: '#6B7280',
  },
  {
    id: 'tekir',
    label: 'Tekir Kedi',
    description: 'NilfCon meydanının klasik sevimli tekiri.',
    defaultName: 'Pamuk',
    color: '#8D847A',
  },
  {
    id: 'sarman',
    label: 'Sarman Kedi',
    description: 'Kremalı süt gibi sıcacık turuncu kedi.',
    defaultName: 'Tarçın',
    color: '#D98E4B',
  },
  {
    id: 'golden',
    label: 'Golden Yavrusu',
    description: 'Kuyruğu durmayan neşeli kış yavrusu.',
    defaultName: 'Zeytin',
    color: '#D9B16C',
  },
  {
    id: 'husky',
    label: 'Sibirya Kurdu',
    description: 'Kar aşığı mavi gözlü husky dostun.',
    defaultName: 'Buz',
    color: '#A7B5C2',
  },
  {
    id: 'fox',
    label: 'Kızıl Tilki',
    description: 'Kabarık kuyruklu oyuncu orman tilkisi.',
    defaultName: 'Kıvılcım',
    color: '#C95A3A',
  },
  {
    id: 'penguin',
    label: 'Buzul Pengueni',
    description: 'Buz pistinin minik papyonlu maskotu.',
    defaultName: 'Pingu',
    color: '#2B394A',
  },
];

export const NAMETAG_COLORS: ColorOption[] = [
  { label: 'NilfCon Altın', value: '#D4A259' },
  { label: 'Yılbaşı Kızılı', value: '#E05A4F' },
  { label: 'Çam Zümrütü', value: '#4CA683' },
  { label: 'Buz Mavisi', value: '#7FB7BE' },
  { label: 'Sıcak Bakır', value: '#E07A5F' },
  { label: 'Lavanta', value: '#A58AD4' },
  { label: 'Krem Beyaz', value: '#F4EFE6' },
  { label: 'Gül', value: '#E08A9D' },
  { label: 'Gökyüzü', value: '#6AAAE0' },
  { label: 'Kehribar', value: '#F2B84B' },
];

export const NILFCON_TITLES: string[] = [
  'NilfCon Müdavimi',
  'Çekirdek Ustası',
  'Salep Gurmesi',
  'Gece DJ’i',
  'Okey Şampiyonu',
  'Tavla Efsanesi',
  'Buz Prensi',
  'Kartopu Nişancısı',
  'Meydan Kameramanı',
  'Karting Pilotu',
  'Boksör Şampiyon',
  'Panayır Kralı',
  '2027 Öncüsü',
  'Kardan Adam Mimarı',
];

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function randomizeAvatar(): AvatarConfig {
  const pet = pick(PET_OPTIONS);
  const topColor = pick(TOP_COLORS).value;
  const scarfColor = pick(SCARF_COLORS).value;
  return {
    skinTone: pick(SKIN_TONES).value,
    hairStyle: Math.floor(Math.random() * HAIR_STYLES.length),
    hairColor: pick(HAIR_COLORS).value,
    eyeStyle: Math.floor(Math.random() * EYE_STYLES.length),
    eyeColor: pick(EYE_COLORS).value,
    eyebrowStyle: Math.floor(Math.random() * EYEBROW_STYLES.length),
    beardStyle: Math.random() < 0.32 ? 1 + Math.floor(Math.random() * (BEARD_STYLES.length - 1)) : 0,
    glassesStyle: Math.random() < 0.35 ? 1 + Math.floor(Math.random() * (GLASSES_STYLES.length - 1)) : 0,
    blush: Math.random() < 0.8,
    hatStyle: Math.random() < 0.82 ? 1 + Math.floor(Math.random() * (HAT_STYLES.length - 1)) : 0,
    hatColor: pick(HAT_COLORS).value,
    topStyle: Math.floor(Math.random() * TOP_STYLES.length),
    topColor,
    topAccent: scarfColor,
    bottomStyle: Math.floor(Math.random() * BOTTOM_STYLES.length),
    bottomColor: pick(BOTTOM_COLORS).value,
    shoeColor: pick(SHOE_COLORS).value,
    scarfStyle: Math.random() < 0.78 ? 1 + Math.floor(Math.random() * (SCARF_STYLES.length - 1)) : 0,
    scarfColor,
    backAccessory: Math.random() < 0.55 ? 1 + Math.floor(Math.random() * (BACK_ACCESSORIES.length - 1)) : 0,
    pet: pet.id,
    petName: pet.defaultName || 'Dost',
    nametagColor: pick(NAMETAG_COLORS).value,
    title: pick(NILFCON_TITLES),
    chibiScale: Number((0.94 + Math.random() * 0.12).toFixed(2)),
  };
}
