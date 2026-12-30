export type InventoryCategory = 'food' | 'festive' | 'equipment' | 'social';

export type ItemUseAction =
  | 'eat_seeds'
  | 'drink_warm'
  | 'eat_food'
  | 'sparkler'
  | 'confetti'
  | 'firework_hand'
  | 'party_horn'
  | 'snowball_throw'
  | 'snow_spray'
  | 'build_snowman'
  | 'glowstick'
  | 'handheld_camera'
  | 'place_tripod'
  | 'flashlight'
  | 'megaphone'
  | 'binoculars'
  | 'scooter'
  | 'play_guitar'
  | 'play_darbuka'
  | 'umbrella'
  | 'compass'
  | 'feed_pet'
  | 'throw_gift'
  | 'hand_warmer'
  | 'inspect';

export interface InventoryItemDef {
  id: string;
  name: string;
  shortName: string;
  category: InventoryCategory;
  icon: string;
  description: string;
  action: ItemUseAction;
  consumable: boolean;
  defaultQty: number;
  maxQty: number;
  color: string;
  accentColor?: string;
  ticketCost?: number;
}

export interface InventorySlot {
  itemId: string;
  qty: number;
}

export const HOTBAR_SIZE = 6;

export const INVENTORY_CATALOG: InventoryItemDef[] = [
  // Yiyecek & İçecek (8)
  {
    id: 'cekirdek',
    name: 'Çekirdek Külahı',
    shortName: 'Çekirdek',
    category: 'food',
    icon: '🌻',
    description: 'Bankta oturup çıt-çıt çitlemek için taze tuzlu ay çekirdeği.',
    action: 'eat_seeds',
    consumable: true,
    defaultQty: 12,
    maxQty: 50,
    color: '#D4A259',
    accentColor: '#3B2F2F',
  },
  {
    id: 'salep',
    name: 'Tarçınlı Sıcak Salep',
    shortName: 'Salep',
    category: 'food',
    icon: '🥛',
    description: 'Kış soğuğunda içini ısıtan bol tarçınlı salep bardağı.',
    action: 'drink_warm',
    consumable: true,
    defaultQty: 4,
    maxQty: 20,
    color: '#F4EFE6',
    accentColor: '#A65D37',
  },
  {
    id: 'cay',
    name: 'İnce Belli Çay',
    shortName: 'Çay',
    category: 'food',
    icon: '🫖',
    description: 'NilfCon Kahvehanesinden tavşan kanı demleme çay.',
    action: 'drink_warm',
    consumable: true,
    defaultQty: 6,
    maxQty: 25,
    color: '#B5382A',
    accentColor: '#F4EFE6',
  },
  {
    id: 'kestane',
    name: 'Közde Kestane',
    shortName: 'Kestane',
    category: 'food',
    icon: '🌰',
    description: 'Meydan arabasından yeni çıkmış dumanı üstünde kestane.',
    action: 'eat_food',
    consumable: true,
    defaultQty: 5,
    maxQty: 20,
    color: '#5C3A21',
    accentColor: '#D4A259',
  },
  {
    id: 'hot_chocolate',
    name: 'Sıcak Çikolata',
    shortName: 'Çikolata',
    category: 'food',
    icon: '☕',
    description: 'Üzeri minik marşmelovlu koyu kış çikolatası.',
    action: 'drink_warm',
    consumable: true,
    defaultQty: 3,
    maxQty: 15,
    color: '#4A2C2A',
    accentColor: '#F4EFE6',
  },
  {
    id: 'elma_sekeri',
    name: 'Elma Şekeri',
    shortName: 'Elma Ş.',
    category: 'food',
    icon: '🍎',
    description: 'Panayır klasiği parlak kırmızı şekerli elma.',
    action: 'eat_food',
    consumable: true,
    defaultQty: 2,
    maxQty: 15,
    color: '#C24136',
    accentColor: '#D4A259',
    ticketCost: 15,
  },
  {
    id: 'kurabiye',
    name: 'Zencefilli Kurabiye',
    shortName: 'Kurabiye',
    category: 'food',
    icon: '🍪',
    description: 'Tarçınlı, zencefilli yılbaşı adamı kurabiyesi.',
    action: 'eat_food',
    consumable: true,
    defaultQty: 4,
    maxQty: 20,
    color: '#B87B44',
    accentColor: '#F4EFE6',
  },
  {
    id: 'yilbasi_pastasi',
    name: 'Yılbaşı Pasta Dilimi',
    shortName: 'Pasta',
    category: 'food',
    icon: '🍰',
    description: '2027 kutlamasına özel kırmızı meyveli pasta dilimi.',
    action: 'eat_food',
    consumable: true,
    defaultQty: 2,
    maxQty: 10,
    color: '#F4EFE6',
    accentColor: '#C24136',
    ticketCost: 25,
  },

  // Yılbaşı & Eğlence (8)
  {
    id: 'maytap',
    name: 'Yanan Maytap',
    shortName: 'Maytap',
    category: 'festive',
    icon: '✨',
    description: 'Elde altın kıvılcımlar saçan yılbaşı maytabı.',
    action: 'sparkler',
    consumable: true,
    defaultQty: 6,
    maxQty: 30,
    color: '#F2C14E',
    accentColor: '#FFF3C4',
  },
  {
    id: 'konfeti',
    name: 'Konfeti Tabancası',
    shortName: 'Konfeti',
    category: 'festive',
    icon: '🎉',
    description: 'Meydana rengarenk yılbaşı konfeti yağmuru patlatır.',
    action: 'confetti',
    consumable: true,
    defaultQty: 5,
    maxQty: 20,
    color: '#D4A259',
    accentColor: '#C24136',
  },
  {
    id: 'mini_fisek',
    name: 'Mini El Havai Fişeği',
    shortName: 'Fişek',
    category: 'festive',
    icon: '🎆',
    description: 'Bulunduğun yerden gökyüzüne tek atışlık havai fişek fırlatır.',
    action: 'firework_hand',
    consumable: true,
    defaultQty: 3,
    maxQty: 15,
    color: '#C24136',
    accentColor: '#F2C14E',
    ticketCost: 30,
  },
  {
    id: 'parti_dudugu',
    name: 'Parti Düdüğü',
    shortName: 'Düdük',
    category: 'festive',
    icon: '📯',
    description: 'Neşeli yılbaşı düdüğü çalar ve etrafa dikkat çeker.',
    action: 'party_horn',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#D4A259',
    accentColor: '#2D5447',
  },
  {
    id: 'kartopu_paketi',
    name: 'Kartopu Paketi',
    shortName: 'Kartopu',
    category: 'festive',
    icon: '❄️',
    description: 'Meydanda her an eğlence için sıkıştırılmış kar topları.',
    action: 'snowball_throw',
    consumable: true,
    defaultQty: 15,
    maxQty: 50,
    color: '#EEF5FA',
    accentColor: '#90B8D4',
  },
  {
    id: 'kar_spreyi',
    name: 'Parıltılı Kar Spreyi',
    shortName: 'Kar Spreyi',
    category: 'festive',
    icon: '🫧',
    description: 'Havadaki dostlarının üstüne hafif simli kar püskürtür.',
    action: 'snow_spray',
    consumable: true,
    defaultQty: 5,
    maxQty: 20,
    color: '#CFE4F2',
    accentColor: '#FFFFFF',
  },
  {
    id: 'kardan_adam_kiti',
    name: 'Kardan Adam Kiti',
    shortName: 'Kardan Adam',
    category: 'festive',
    icon: '☃️',
    description: 'Meydana mini bir havuç burunlu kardan adam diker.',
    action: 'build_snowman',
    consumable: true,
    defaultQty: 2,
    maxQty: 5,
    color: '#F4EFE6',
    accentColor: '#E07A5F',
    ticketCost: 35,
  },
  {
    id: 'glowstick',
    name: 'Sıcak Fosfor Çubuk',
    shortName: 'Çubuk',
    category: 'festive',
    icon: '🕯️',
    description: 'DJ sahnesinde ritme göre sallanan parlak amber çubuk.',
    action: 'glowstick',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#F4A261',
    accentColor: '#FFE5B4',
  },

  // Kamera & Ekipman (10)
  {
    id: 'el_kamerasi',
    name: 'El Kamerası (POV / Vlog)',
    shortName: 'El Kamerası',
    category: 'equipment',
    icon: '📹',
    description: 'Elde gezdirerek meydanı POV veya Vlog/Selfie modunda kaydet.',
    action: 'handheld_camera',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#2B3038',
    accentColor: '#C24136',
  },
  {
    id: 'tripod_seti',
    name: 'Tripod Kamera Seti',
    shortName: 'Tripod',
    category: 'equipment',
    icon: '🎥',
    description: 'Bulunduğun yere sabit 3D tripod kamera yerleştir (en fazla 6).',
    action: 'place_tripod',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#343A44',
    accentColor: '#D4A259',
  },
  {
    id: 'el_feneri',
    name: 'El Feneri',
    shortName: 'Fener',
    category: 'equipment',
    icon: '🔦',
    description: 'Gerçek dinamik ışık huzmesi açıp kapatarak karanlığı aydınlatır.',
    action: 'flashlight',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#2D5447',
    accentColor: '#FFE8A3',
  },
  {
    id: 'megafon',
    name: 'NilfCon Megafon',
    shortName: 'Megafon',
    category: 'equipment',
    icon: '📣',
    description: 'Bir sonraki chat mesajını altın çerçeveli duyuru balonu yapar.',
    action: 'megaphone',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#C24136',
    accentColor: '#F4EFE6',
  },
  {
    id: 'durbun',
    name: 'Kış Dürbünü',
    shortName: 'Dürbün',
    category: 'equipment',
    icon: '🔭',
    description: 'Uzak kuleyi, pisti veya arkadaşlarını yakından izlemek için zoom.',
    action: 'binoculars',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#3B3F46',
    accentColor: '#D4A259',
  },
  {
    id: 'scooter_anahtari',
    name: 'Katlanabilir Scooter',
    shortName: 'Scooter',
    category: 'equipment',
    icon: '🛴',
    description: 'İstediğin yerde elektrikli scooter açıp meydanı hızlı gez.',
    action: 'scooter',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#2D5447',
    accentColor: '#D4A259',
  },
  {
    id: 'gitar',
    name: 'Akustik Gitar',
    shortName: 'Gitar',
    category: 'equipment',
    icon: '🎸',
    description: 'Ateş başında sıcak yılbaşı akorları çal.',
    action: 'play_guitar',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#A6633C',
    accentColor: '#3E2723',
  },
  {
    id: 'darbuka',
    name: 'Pirinç Darbuka',
    shortName: 'Darbuka',
    category: 'equipment',
    icon: '🥁',
    description: 'Meydanda düm-tek ritim tutturarak ekibi coştur.',
    action: 'play_darbuka',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#D4A259',
    accentColor: '#F4EFE6',
  },
  {
    id: 'semsiye',
    name: 'Ekose Şemsiye',
    shortName: 'Şemsiye',
    category: 'equipment',
    icon: '☂️',
    description: 'Yoğun kar yağışında şık bir koruma sağlar.',
    action: 'umbrella',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#2D5447',
    accentColor: '#C24136',
  },
  {
    id: 'pusula',
    name: 'Pirinç Pusula',
    shortName: 'Pusula',
    category: 'equipment',
    icon: '🧭',
    description: 'Kuzeyi ve NilfCon 2027 Kulesini gösterir.',
    action: 'compass',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#D4A259',
    accentColor: '#1E242B',
  },

  // Sosyal & Koleksiyon (6)
  {
    id: 'panayir_bileti',
    name: 'NilfCon Panayır Bileti',
    shortName: 'Bilet',
    category: 'social',
    icon: '🎟️',
    description: 'Panayır oyunlarından kazanılan bilet; özel eşyalar açar.',
    action: 'inspect',
    consumable: false,
    defaultQty: 20,
    maxQty: 999,
    color: '#D4A259',
    accentColor: '#C24136',
  },
  {
    id: 'mama',
    name: 'Evcil Hayvan Maması',
    shortName: 'Mama',
    category: 'social',
    icon: '🦴',
    description: 'Evcil hayvanını ve meydan kedilerini besleyip sevindirir.',
    action: 'feed_pet',
    consumable: true,
    defaultQty: 8,
    maxQty: 30,
    color: '#B87B44',
    accentColor: '#F4EFE6',
  },
  {
    id: 'hediye_paketi',
    name: 'Kırmızı Hediye Paketi',
    shortName: 'Hediye',
    category: 'social',
    icon: '🎁',
    description: 'Arkadaşının önüne sürpriz yılbaşı hediye kutusu bırakır.',
    action: 'throw_gift',
    consumable: true,
    defaultQty: 3,
    maxQty: 15,
    color: '#C24136',
    accentColor: '#D4A259',
  },
  {
    id: 'el_isiticisi',
    name: 'Cep El Isıtıcısı',
    shortName: 'Isıtıcı',
    category: 'social',
    icon: '🔥',
    description: 'Kartopu donma etkisini anında eritir ve iç ısıtır.',
    action: 'hand_warmer',
    consumable: true,
    defaultQty: 3,
    maxQty: 10,
    color: '#E07A5F',
    accentColor: '#FFE5B4',
  },
  {
    id: 'altin_anahtar',
    name: 'Altın Yılbaşı Anahtarı',
    shortName: 'Anahtar',
    category: 'social',
    icon: '🗝️',
    description: 'NilfCon 2027 kurucu arkadaş koleksiyon parçası.',
    action: 'inspect',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#D4A259',
    accentColor: '#FFF3C4',
    ticketCost: 120,
  },
  {
    id: 'nilfcon_rozeti',
    name: 'NilfCon 2027 Hatıra Rozeti',
    shortName: 'Rozet',
    category: 'social',
    icon: '🏅',
    description: 'Birlikte girilen 2027 yılbaşının kalıcı anı rozeti.',
    action: 'inspect',
    consumable: false,
    defaultQty: 1,
    maxQty: 1,
    color: '#2D5447',
    accentColor: '#D4A259',
  },
];

export const INVENTORY_MAP: Record<string, InventoryItemDef> = Object.fromEntries(
  INVENTORY_CATALOG.map((item) => [item.id, item])
);

export const DEFAULT_HOTBAR: (string | null)[] = [
  'el_kamerasi',
  'cekirdek',
  'maytap',
  'konfeti',
  'el_feneri',
  'megafon',
];

export function createDefaultInventory(): InventorySlot[] {
  return INVENTORY_CATALOG.filter((item) => !item.ticketCost || item.id === 'elma_sekeri' || item.id === 'nilfcon_rozeti').map((item) => ({
    itemId: item.id,
    qty: item.defaultQty,
  }));
}

export function getItemDef(itemId: string | null | undefined): InventoryItemDef | null {
  if (!itemId) return null;
  return INVENTORY_MAP[itemId] ?? null;
}

export function consumeInventoryItem(
  inventory: InventorySlot[],
  itemId: string,
  amount = 1,
  forceConsume = false
): { next: InventorySlot[]; ok: boolean } {
  if (!Number.isFinite(amount) || amount <= 0) return { next: inventory, ok: false };
  const def = getItemDef(itemId);
  if (!def) return { next: inventory, ok: false };
  const idx = inventory.findIndex((s) => s.itemId === itemId);
  if (idx === -1) return { next: inventory, ok: false };
  if (!def.consumable && !forceConsume) return { next: inventory, ok: true };
  const slot = inventory[idx];
  if (slot.qty < amount) return { next: inventory, ok: false };
  const next = inventory.map((s, i) => (i === idx ? { ...s, qty: s.qty - amount } : s));
  return { next, ok: true };
}

export function spendTickets(
  inventory: InventorySlot[],
  cost: number
): { next: InventorySlot[]; ok: boolean } {
  return consumeInventoryItem(inventory, 'panayir_bileti', cost, true);
}

export function addInventoryItem(
  inventory: InventorySlot[],
  itemId: string,
  amount = 1
): InventorySlot[] {
  const def = getItemDef(itemId);
  if (!def) return inventory;
  const idx = inventory.findIndex((s) => s.itemId === itemId);
  if (idx === -1) {
    return [...inventory, { itemId, qty: Math.min(def.maxQty, amount) }];
  }
  return inventory.map((s, i) =>
    i === idx ? { ...s, qty: Math.min(def.maxQty, s.qty + amount) } : s
  );
}
