import React, { useEffect, useState } from 'react';
import { Ticket, X } from 'lucide-react';
import {
  HOTBAR_SIZE,
  INVENTORY_CATALOG,
  type InventoryCategory,
  type InventoryItemDef,
} from '@nilfcon/shared';
import {
  getGameActions,
  getTicketBalance,
  useGameStore,
} from '@/store/useGameStore';

type TabFilter = 'all' | InventoryCategory;

const CATEGORY_TABS: { id: TabFilter; label: string }[] = [
  { id: 'all', label: 'Tümü' },
  { id: 'food', label: 'Yiyecek' },
  { id: 'festive', label: 'Yılbaşı' },
  { id: 'equipment', label: 'Ekipman' },
  { id: 'social', label: 'Sosyal' },
];

export const InventoryPanel: React.FC = () => {
  const inventoryOpen = useGameStore((s) => s.inventoryOpen);
  const inventory = useGameStore((s) => s.inventory);
  const hotbar = useGameStore((s) => s.hotbar);
  const setInventoryOpen = useGameStore((s) => s.setInventoryOpen);
  const assignToHotbar = useGameStore((s) => s.assignToHotbar);
  const redeemTicketItem = useGameStore((s) => s.redeemTicketItem);
  const showToast = useGameStore((s) => s.showToast);

  const [tab, setTab] = useState<TabFilter>('all');
  const [slotPickerItemId, setSlotPickerItemId] = useState<string | null>(null);

  useEffect(() => {
    if (!inventoryOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInventoryOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inventoryOpen, setInventoryOpen]);

  if (!inventoryOpen) return null;

  const tickets = getTicketBalance(inventory);
  const qtyMap = new Map(inventory.map((s) => [s.itemId, s.qty]));

  const items =
    tab === 'all'
      ? INVENTORY_CATALOG
      : INVENTORY_CATALOG.filter((item) => item.category === tab);

  const handleUse = (item: InventoryItemDef) => {
    const qty = qtyMap.get(item.id) ?? 0;
    if (qty <= 0 && item.consumable) {
      showToast(`${item.shortName} kalmadı.`);
      return;
    }
    const existingIdx = hotbar.indexOf(item.id);
    if (existingIdx !== -1) {
      useGameStore.getState().setActiveHotbarSlot(existingIdx);
    }
    getGameActions().onUseItem?.(item.id);
    showToast(`${item.icon} ${item.shortName} kuşanıldı / kullanıldı.`);
  };

  const handleAssign = (item: InventoryItemDef, slotIdx: number) => {
    assignToHotbar(slotIdx, item.id);
    setSlotPickerItemId(null);
    showToast(`${item.icon} ${item.shortName} → Slot ${slotIdx + 1}`);
  };

  return (
    <div
      className="nc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setInventoryOpen(false);
      }}
    >
      <div className="nc-modal" role="dialog" aria-modal="true" aria-labelledby="nc-inv-title">
        <div className="nc-modal-header">
          <div>
            <div className="nc-eyebrow" style={{ fontSize: 10 }}>
              NilfCon Çantası · {INVENTORY_CATALOG.length} Eşya
            </div>
            <h2 id="nc-inv-title" className="nc-modal-title">
              Envanter &amp; Bilet Dükkânı
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              className="nc-badge"
              style={{ borderColor: 'var(--nc-brass-border)', color: 'var(--nc-brass-bright)' }}
            >
              <Ticket size={14} />
              <span className="nc-mono">{tickets} Bilet</span>
            </div>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Envanteri kapat"
              onClick={() => setInventoryOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div
          style={{
            padding: '10px 20px',
            borderBottom: '1px solid var(--nc-border)',
            background: 'rgba(20, 23, 28, 0.42)',
          }}
        >
          <div className="nc-tabs nc-scroll" role="tablist" aria-label="Eşya Kategorileri">
            {CATEGORY_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`nc-tab ${tab === t.id ? 'nc-tab-active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="nc-modal-body nc-scroll">
          <div className="nc-grid-cards">
            {items.map((item) => {
              const qty = qtyMap.get(item.id) ?? 0;
              const owned = qty > 0;
              const hotbarSlot = hotbar.indexOf(item.id);
              const pickingSlot = slotPickerItemId === item.id;
              const canRedeem = Boolean(item.ticketCost) && tickets >= (item.ticketCost ?? 0);

              return (
                <article
                  key={item.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: 12,
                    borderRadius: 10,
                    background: owned ? 'rgba(36, 43, 52, 0.85)' : 'rgba(24, 28, 34, 0.65)',
                    border: hotbarSlot !== -1
                      ? '1px solid var(--nc-brass)'
                      : '1px solid var(--nc-border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <div
                      style={{
                        width: 42,
                        height: 42,
                        flexShrink: 0,
                        borderRadius: 9,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 22,
                        background: `${item.color}28`,
                        border: `1px solid ${item.color}66`,
                      }}
                    >
                      {item.icon}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: 'var(--nc-text)',
                          lineHeight: 1.25,
                        }}
                      >
                        {item.name}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          marginTop: 3,
                          fontSize: 11,
                          color: 'var(--nc-text-muted)',
                        }}
                      >
                        <span className="nc-mono">
                          {item.consumable ? `x${qty}` : owned ? 'Süresiz' : 'Kilitli'}
                        </span>
                        {hotbarSlot !== -1 && (
                          <span style={{ color: 'var(--nc-brass-bright)', fontWeight: 700 }}>
                            · Slot {hotbarSlot + 1}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <p
                    style={{
                      margin: 0,
                      fontSize: 11.5,
                      lineHeight: 1.38,
                      color: 'var(--nc-text-muted)',
                      flex: 1,
                    }}
                  >
                    {item.description}
                  </p>

                  {pickingSlot ? (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {Array.from({ length: HOTBAR_SIZE }, (_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className={`nc-btn nc-btn-sm ${hotbarSlot === idx ? 'nc-btn-primary' : ''}`}
                          style={{ flex: 1, minWidth: 28, padding: 0, minHeight: 28 }}
                          onClick={() => handleAssign(item, idx)}
                        >
                          {idx + 1}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="nc-btn nc-btn-ghost nc-btn-sm"
                        style={{ padding: '0 6px', minHeight: 28 }}
                        onClick={() => setSlotPickerItemId(null)}
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {owned && (
                        <>
                          <button
                            type="button"
                            className="nc-btn nc-btn-primary nc-btn-sm"
                            style={{ flex: 1, fontSize: 11.5, minHeight: 30 }}
                            onClick={() => handleUse(item)}
                          >
                            Eline Al / Kullan
                          </button>
                          <button
                            type="button"
                            className="nc-btn nc-btn-sm"
                            style={{ fontSize: 11, minHeight: 30, padding: '0 8px' }}
                            title="Hızlı Slota Ata (1–6)"
                            onClick={() => setSlotPickerItemId(item.id)}
                          >
                            Slot
                          </button>
                        </>
                      )}

                      {item.ticketCost && (
                        <button
                          type="button"
                          className={`nc-btn nc-btn-sm ${owned ? 'nc-btn-pine' : 'nc-btn-primary'}`}
                          style={{
                            width: owned ? '100%' : undefined,
                            flex: owned ? undefined : 1,
                            fontSize: 11.5,
                            minHeight: 30,
                          }}
                          disabled={!canRedeem || (!item.consumable && owned) || qty >= item.maxQty}
                          onClick={() => redeemTicketItem(item.id)}
                        >
                          <Ticket size={12} />
                          {!item.consumable && owned
                            ? 'Alındı'
                            : `${item.ticketCost} Bilet ile Al`}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
