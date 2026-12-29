import {
  DEFAULT_HOTBAR,
  HOTBAR_SIZE,
  INVENTORY_CATALOG,
  addInventoryItem,
  consumeInventoryItem,
  createDefaultInventory,
  getItemDef,
  type InventoryItemDef,
  type InventorySlot,
  type ItemUseAction,
} from '@nilfcon/shared';

const STORAGE_KEY = 'nilfcon_inventory_v1';
const TICKET_ITEM_ID = 'panayir_bileti';

interface PersistedInventory {
  inventory: InventorySlot[];
  hotbar: (string | null)[];
  activeSlot: number;
}

export interface InventoryActionEvent {
  item: InventoryItemDef;
  action: ItemUseAction;
  remainingQty: number;
}

export type InventoryActionListener = (event: InventoryActionEvent) => void;
export type InventoryChangeListener = () => void;

export class InventorySystem {
  private inventory: InventorySlot[];
  private hotbar: (string | null)[];
  private activeSlot = 0;
  private actionListeners = new Set<InventoryActionListener>();
  private changeListeners = new Set<InventoryChangeListener>();

  constructor() {
    const loaded = this.load();
    if (loaded) {
      this.inventory = loaded.inventory;
      this.hotbar = loaded.hotbar;
      this.activeSlot = loaded.activeSlot;
    } else {
      this.inventory = createDefaultInventory();
      this.hotbar = [...DEFAULT_HOTBAR].slice(0, HOTBAR_SIZE);
      while (this.hotbar.length < HOTBAR_SIZE) {
        this.hotbar.push(null);
      }
      this.activeSlot = 0;
      this.save();
    }
  }

  private load(): PersistedInventory | null {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<PersistedInventory>;
      if (!Array.isArray(parsed.inventory) || !Array.isArray(parsed.hotbar)) {
        return null;
      }

      const validIds = new Set(INVENTORY_CATALOG.map((item) => item.id));
      const inventory: InventorySlot[] = [];
      for (const entry of parsed.inventory) {
        if (
          entry &&
          typeof entry.itemId === 'string' &&
          validIds.has(entry.itemId) &&
          typeof entry.qty === 'number' &&
          Number.isFinite(entry.qty) &&
          entry.qty >= 0
        ) {
          const def = getItemDef(entry.itemId);
          if (def) {
            inventory.push({
              itemId: entry.itemId,
              qty: Math.min(def.maxQty, Math.floor(entry.qty)),
            });
          }
        }
      }

      if (inventory.length === 0) return null;

      const hotbar: (string | null)[] = [];
      for (let i = 0; i < HOTBAR_SIZE; i++) {
        const candidate = parsed.hotbar[i];
        hotbar.push(
          typeof candidate === 'string' && validIds.has(candidate) ? candidate : null
        );
      }

      const activeSlot =
        typeof parsed.activeSlot === 'number'
          ? Math.max(0, Math.min(HOTBAR_SIZE - 1, Math.floor(parsed.activeSlot)))
          : 0;

      return { inventory, hotbar, activeSlot };
    } catch {
      return null;
    }
  }

  private save(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const payload: PersistedInventory = {
        inventory: this.inventory,
        hotbar: this.hotbar,
        activeSlot: this.activeSlot,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage full or unavailable
    }
  }

  private emitChange(): void {
    for (const listener of this.changeListeners) {
      listener();
    }
  }

  onAction(listener: InventoryActionListener): () => void {
    this.actionListeners.add(listener);
    return () => {
      this.actionListeners.delete(listener);
    };
  }

  onChange(listener: InventoryChangeListener): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  getInventory(): InventorySlot[] {
    return this.inventory.map((slot) => ({ ...slot }));
  }

  getCatalog(): InventoryItemDef[] {
    return INVENTORY_CATALOG;
  }

  getHotbar(): (string | null)[] {
    return [...this.hotbar];
  }

  getActiveSlot(): number {
    return this.activeSlot;
  }

  getActiveItemId(): string | null {
    return this.hotbar[this.activeSlot] ?? null;
  }

  getItemQty(itemId: string): number {
    const slot = this.inventory.find((s) => s.itemId === itemId);
    return slot ? slot.qty : 0;
  }

  setActiveSlot(idx: number): void {
    const clamped = Math.max(0, Math.min(HOTBAR_SIZE - 1, Math.floor(idx)));
    if (clamped === this.activeSlot) return;
    this.activeSlot = clamped;
    this.save();
    this.emitChange();
  }

  assignToHotbar(slotIdx: number, itemId: string | null): void {
    const idx = Math.max(0, Math.min(HOTBAR_SIZE - 1, Math.floor(slotIdx)));
    if (itemId !== null && !getItemDef(itemId)) return;
    this.hotbar[idx] = itemId;
    this.save();
    this.emitChange();
  }

  useActiveItem(): { ok: boolean; item: InventoryItemDef | null; reason?: string } {
    const itemId = this.getActiveItemId();
    if (!itemId) {
      return { ok: false, item: null, reason: 'Aktif slotta eşya yok.' };
    }
    return this.useItem(itemId);
  }

  useItem(itemId: string): { ok: boolean; item: InventoryItemDef | null; reason?: string } {
    const def = getItemDef(itemId);
    if (!def) {
      return { ok: false, item: null, reason: 'Eşya bulunamadı.' };
    }

    const result = consumeInventoryItem(this.inventory, itemId, 1);
    if (!result.ok) {
      return { ok: false, item: def, reason: `${def.shortName} kalmadı!` };
    }

    this.inventory = result.next;
    this.save();
    this.emitChange();

    const remainingQty = this.getItemQty(itemId);
    const event: InventoryActionEvent = {
      item: def,
      action: def.action,
      remainingQty,
    };
    for (const listener of this.actionListeners) {
      listener(event);
    }
    return { ok: true, item: def };
  }

  addItem(itemId: string, qty = 1): boolean {
    const def = getItemDef(itemId);
    if (!def || qty <= 0) return false;
    this.inventory = addInventoryItem(this.inventory, itemId, Math.floor(qty));
    this.save();
    this.emitChange();
    return true;
  }

  getTickets(): number {
    return this.getItemQty(TICKET_ITEM_ID);
  }

  purchaseWithTickets(itemId: string): { ok: boolean; message: string } {
    const def = getItemDef(itemId);
    if (!def) {
      return { ok: false, message: 'Eşya bulunamadı.' };
    }
    if (!def.ticketCost || def.ticketCost <= 0) {
      return { ok: false, message: 'Bu eşya bilet ile satılmıyor.' };
    }

    const currentQty = this.getItemQty(itemId);
    if (!def.consumable && currentQty >= def.maxQty) {
      return { ok: false, message: `${def.shortName} zaten envanterinde.` };
    }
    if (currentQty >= def.maxQty) {
      return { ok: false, message: `${def.shortName} için yer kalmadı.` };
    }

    const tickets = this.getTickets();
    if (tickets < def.ticketCost) {
      return {
        ok: false,
        message: `Yetersiz bilet! (${def.ticketCost} bilet gerekli, sende ${tickets} var)`,
      };
    }

    const spent = consumeInventoryItem(this.inventory, TICKET_ITEM_ID, def.ticketCost);
    if (!spent.ok) {
      return { ok: false, message: 'Bilet harcanamadı.' };
    }

    this.inventory = addInventoryItem(spent.next, itemId, 1);
    this.save();
    this.emitChange();
    return { ok: true, message: `${def.name} satın alındı!` };
  }

  resetToDefault(): void {
    this.inventory = createDefaultInventory();
    this.hotbar = [...DEFAULT_HOTBAR].slice(0, HOTBAR_SIZE);
    while (this.hotbar.length < HOTBAR_SIZE) {
      this.hotbar.push(null);
    }
    this.activeSlot = 0;
    this.save();
    this.emitChange();
  }
}
