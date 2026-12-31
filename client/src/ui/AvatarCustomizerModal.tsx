import React, { useEffect, useState } from 'react';
import { Check, Shuffle, X } from 'lucide-react';
import type { AvatarConfig, PetType } from '@nilfcon/shared';
import {
  BACK_ACCESSORIES,
  GLASSES_STYLES,
  HAT_STYLES,
} from '@/avatar/AvatarCatalog';
import { getGameActions, useGameStore } from '@/store/useGameStore';

type StudioTab = 'face' | 'hat' | 'outfit' | 'accessory' | 'pet' | 'nametag';

export const AVATAR_STUDIO_CATALOG = {
  skinTones: ['#FCE0C8', '#F1C7A3', '#E0AE84', '#C68B59', '#9C6644', '#6E473B', '#4B3126'],
  hairColors: ['#1C1715', '#2B1F1A', '#5C3A21', '#8D5524', '#C49A6C', '#E0C08B', '#8E3B2E', '#B3B7BD', '#2D5447'],
  eyeColors: ['#2B1F1A', '#3B2820', '#5E4226', '#2D5447', '#4A6FA5', '#6B7280'],
  clothingColors: [
    '#2D5447',
    '#C24136',
    '#D4A259',
    '#252B34',
    '#34495E',
    '#5C3A21',
    '#F4EFE6',
    '#6D4C41',
    '#8B2E2E',
    '#3B5949',
    '#4A5568',
  ],
  nametagColors: ['#D4A259', '#F4EFE6', '#C24136', '#5BA882', '#7FB7BE', '#E09F5A', '#D97C6A'],
  hairStyles: [
    'Kısa Klasik', 'Dağınık Bukle', 'Yana Ayrık', 'Dalgalı Orta',
    'Küt Bob', 'Uzun Düz', 'At Kuyruğu', 'Topuz',
    'Kıvırcık Afro', 'Geriye Taralı', 'Perçemli', 'İki Örgü',
    'Punk Kısa', 'Bere Altı Saç', 'Kel / Traşlı', 'Rüzgarlı',
  ],
  eyeStyles: [
    'Sıcak Yuvarlak', 'Gülümseyen', 'Uykulu', 'Parlak',
    'Kararlı', 'Yıldızlı', 'Göz Kırpan', 'Kedi Gözü',
  ],
  eyebrowStyles: ['Doğal', 'Kalın', 'Kavisli', 'Düz', 'İnce', 'Neşeli'],
  beardStyles: ['Yok', 'Kirli Sakal', 'Klasik Bıyık', 'Top Sakal', 'Kış Sakalı', 'Uzun Sakal'],
  glassesStyles: GLASSES_STYLES.map((item) => item.label),
  hatStyles: HAT_STYLES.map((item) => item.label),
  topStyles: [
    'Boğazlı Kazak', 'NilfCon Mont', 'Ekose Gömlek', 'Kapüşonlu',
    'Yün Palto', 'Kadife Ceket', 'Noel Kazak', 'Deri Ceket',
    'Sweatshirt', 'Kar Tulumu', 'Hırka', 'Şişme Yelek',
    'Tweed Ceket', 'Pijama Üstü',
  ],
  bottomStyles: [
    'Klasik Pantolon', 'Kot', 'Kargo', 'Ekose Pantolon',
    'Eşofman', 'Yün Etek', 'Şort + Tayt', 'Tulum Altı',
    'Deri Pantolon', 'Krem Chino',
  ],
  scarfStyles: ['Yok', 'Uzun Yün Atkı', 'Boğazlık', 'Ekose Atkı', 'Pirinç İğneli Şal', 'Kalın Örgü', 'Kürk Yaka'],
  backAccessories: BACK_ACCESSORIES.map((item) => item.label),
  pets: [
    { id: 'none' as PetType, icon: '∅', label: 'Yok' },
    { id: 'tekir' as PetType, icon: '🐱', label: 'Tekir Kedi' },
    { id: 'sarman' as PetType, icon: '🐈', label: 'Sarman Kedi' },
    { id: 'golden' as PetType, icon: '🐕', label: 'Golden' },
    { id: 'husky' as PetType, icon: '🐺', label: 'Husky' },
    { id: 'fox' as PetType, icon: '🦊', label: 'Kızıl Tilki' },
    { id: 'penguin' as PetType, icon: '🐧', label: 'Penguen' },
  ],
  titles: [
    'NilfCon Müdavimi',
    'Kahvehane Ustası',
    'Buz Pist Prensi',
    'Karting Pilotu',
    'DJ Kabin Şefi',
    'Fotoğraf Yönetmeni',
    'Kartopu Keskin Nişancısı',
    'Sıcak Salep Gurmesi',
  ],
};

const STUDIO_TABS: { id: StudioTab; label: string }[] = [
  { id: 'face', label: 'Yüz & Saç' },
  { id: 'hat', label: 'Şapka' },
  { id: 'outfit', label: 'Kıyafet' },
  { id: 'accessory', label: 'Aksesuar' },
  { id: 'pet', label: 'Evcil Hayvan' },
  { id: 'nametag', label: 'Nametag' },
];

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export const AvatarCustomizerModal: React.FC = () => {
  const avatarModalOpen = useGameStore((s) => s.avatarModalOpen);
  const avatar = useGameStore((s) => s.avatar);
  const nickname = useGameStore((s) => s.nickname);
  const setAvatar = useGameStore((s) => s.setAvatar);
  const setAvatarModalOpen = useGameStore((s) => s.setAvatarModalOpen);
  const showToast = useGameStore((s) => s.showToast);

  const [tab, setTab] = useState<StudioTab>('face');
  const [draft, setDraft] = useState<AvatarConfig>(avatar);

  useEffect(() => {
    if (avatarModalOpen) {
      setDraft({ ...avatar });
    }
  }, [avatarModalOpen, avatar]);

  useEffect(() => {
    if (!avatarModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAvatarModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [avatarModalOpen, setAvatarModalOpen]);

  if (!avatarModalOpen) return null;

  const patch = (next: Partial<AvatarConfig>) =>
    setDraft((prev) => ({ ...prev, ...next }));

  const handleRandomize = () => {
    const c = AVATAR_STUDIO_CATALOG;
    setDraft((prev) => ({
      ...prev,
      skinTone: pickRandom(c.skinTones),
      hairStyle: Math.floor(Math.random() * c.hairStyles.length),
      hairColor: pickRandom(c.hairColors),
      eyeStyle: Math.floor(Math.random() * c.eyeStyles.length),
      eyeColor: pickRandom(c.eyeColors),
      eyebrowStyle: Math.floor(Math.random() * c.eyebrowStyles.length),
      beardStyle: Math.floor(Math.random() * c.beardStyles.length),
      glassesStyle: Math.floor(Math.random() * c.glassesStyles.length),
      hatStyle: Math.floor(Math.random() * c.hatStyles.length),
      hatColor: pickRandom(c.clothingColors),
      topStyle: Math.floor(Math.random() * c.topStyles.length),
      topColor: pickRandom(c.clothingColors),
      topAccent: pickRandom(c.clothingColors),
      bottomStyle: Math.floor(Math.random() * c.bottomStyles.length),
      bottomColor: pickRandom(c.clothingColors),
      shoeColor: pickRandom(c.clothingColors),
      scarfStyle: Math.floor(Math.random() * c.scarfStyles.length),
      scarfColor: pickRandom(c.clothingColors),
      backAccessory: Math.floor(Math.random() * c.backAccessories.length),
      pet: pickRandom(c.pets).id,
      nametagColor: pickRandom(c.nametagColors),
      chibiScale: Number((0.92 + Math.random() * 0.16).toFixed(2)),
    }));
  };

  const handleSave = () => {
    setAvatar(draft);
    getGameActions().onUpdateAvatar?.(draft, nickname);
    setAvatarModalOpen(false);
    showToast('Avatar görünümün güncellendi!');
  };

  const renderStyleGrid = (
    labels: string[],
    selected: number,
    onSelect: (idx: number) => void
  ) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(148px, 1fr))', gap: 6 }}>
      {labels.map((label, idx) => (
        <button
          key={label}
          type="button"
          className={`nc-btn nc-btn-sm ${selected === idx ? 'nc-btn-active' : 'nc-btn-ghost'}`}
          style={{
            justifyContent: 'flex-start',
            alignItems: 'flex-start',
            height: 'auto',
            minHeight: 34,
            padding: '6px 10px',
            fontSize: 12,
            lineHeight: 1.25,
            whiteSpace: 'normal',
            textAlign: 'left',
          }}
          onClick={() => onSelect(idx)}
        >
          <span className="nc-mono" style={{ fontSize: 10, opacity: 0.7, flexShrink: 0, marginTop: 1 }}>
            {String(idx + 1).padStart(2, '0')}
          </span>
          <span style={{ overflowWrap: 'anywhere' }}>{label}</span>
        </button>
      ))}
    </div>
  );

  const renderSwatches = (
    label: string,
    colors: string[],
    value: string,
    onChange: (hex: string) => void
  ) => (
    <div>
      <div className="nc-label">{label}</div>
      <div className="nc-swatch-row">
        {colors.map((hex) => (
          <button
            key={hex}
            type="button"
            className={`nc-swatch ${value.toLowerCase() === hex.toLowerCase() ? 'is-active' : ''}`}
            style={{ background: hex }}
            aria-label={`${label} ${hex}`}
            onClick={() => onChange(hex)}
          />
        ))}
      </div>
    </div>
  );

  const activePet = AVATAR_STUDIO_CATALOG.pets.find((p) => p.id === draft.pet);

  return (
    <div
      className="nc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAvatarModalOpen(false);
      }}
    >
      <div className="nc-modal" role="dialog" aria-modal="true" aria-labelledby="nc-avatar-title">
        <div className="nc-modal-header">
          <div>
            <div className="nc-eyebrow" style={{ fontSize: 10 }}>
              NilfCon Chibi Atölyesi
            </div>
            <h2 id="nc-avatar-title" className="nc-modal-title">
              Avatar Stüdyosu
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="nc-btn nc-btn-sm" onClick={handleRandomize}>
              <Shuffle size={14} />
              Rastgele Kombin
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Avatar stüdyosunu kapat"
              onClick={() => setAvatarModalOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Live Color/Identity Preview Strip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: '10px 20px',
            borderBottom: '1px solid var(--nc-border)',
            background: 'rgba(18, 21, 26, 0.72)',
            flexWrap: 'wrap',
          }}
        >
          <svg width="56" height="64" viewBox="0 0 56 64" aria-hidden="true">
            {draft.hatStyle > 0 && (
              <ellipse cx="28" cy="14" rx="15" ry="7" fill={draft.hatColor} />
            )}
            <circle cx="28" cy="24" r="13" fill={draft.skinTone} stroke="#14171c" strokeWidth="1.5" />
            <path d="M15 21 C17 10, 39 10, 41 21" fill={draft.hairColor} />
            <circle cx="23" cy="24" r="2.1" fill={draft.eyeColor} />
            <circle cx="33" cy="24" r="2.1" fill={draft.eyeColor} />
            {draft.blush && (
              <>
                <circle cx="19" cy="28" r="2.3" fill="#E07A5F" opacity="0.45" />
                <circle cx="37" cy="28" r="2.3" fill="#E07A5F" opacity="0.45" />
              </>
            )}
            {draft.scarfStyle > 0 && (
              <rect x="17" y="34" width="22" height="5" rx="2.5" fill={draft.scarfColor} />
            )}
            <rect x="15" y="38" width="26" height="17" rx="7" fill={draft.topColor} stroke={draft.topAccent} strokeWidth="1.5" />
            <rect x="18" y="53" width="8" height="9" rx="3" fill={draft.bottomColor} />
            <rect x="30" y="53" width="8" height="9" rx="3" fill={draft.bottomColor} />
          </svg>

          <div style={{ flex: 1, minWidth: 140 }}>
            <div style={{ fontWeight: 700, fontSize: 15, color: draft.nametagColor }}>
              {nickname.trim() || 'NilfCon Gezgini'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--nc-text-muted)' }}>
              {draft.title || 'NilfCon Müdavimi'} · Boy: <span className="nc-mono">{draft.chibiScale.toFixed(2)}x</span>
              {activePet && activePet.id !== 'none' ? ` · ${activePet.icon} ${draft.petName || activePet.label}` : ''}
            </div>
          </div>

          <div
            className="nc-tabs"
            role="tablist"
            aria-label="Avatar Sekmeleri"
            style={{
              flexBasis: '100%',
              flexWrap: 'wrap',
              overflowX: 'visible',
              gap: 5,
              paddingBottom: 0,
            }}
          >
            {STUDIO_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`nc-tab ${tab === t.id ? 'nc-tab-active' : ''}`}
                style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="nc-modal-body nc-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {tab === 'face' && (
            <>
              {renderSwatches('Ten Rengi', AVATAR_STUDIO_CATALOG.skinTones, draft.skinTone, (skinTone) => patch({ skinTone }))}
              <div>
                <div className="nc-label">Saç Modeli (16)</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.hairStyles, draft.hairStyle, (hairStyle) => patch({ hairStyle }))}
              </div>
              {renderSwatches('Saç Rengi', AVATAR_STUDIO_CATALOG.hairColors, draft.hairColor, (hairColor) => patch({ hairColor }))}
              <div>
                <div className="nc-label">Göz Stili (8)</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.eyeStyles, draft.eyeStyle, (eyeStyle) => patch({ eyeStyle }))}
              </div>
              {renderSwatches('Göz Rengi', AVATAR_STUDIO_CATALOG.eyeColors, draft.eyeColor, (eyeColor) => patch({ eyeColor }))}
              <div>
                <div className="nc-label">Kaş Stili (6)</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.eyebrowStyles, draft.eyebrowStyle, (eyebrowStyle) => patch({ eyebrowStyle }))}
              </div>
              <div>
                <div className="nc-label">Sakal &amp; Bıyık (6)</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.beardStyles, draft.beardStyle, (beardStyle) => patch({ beardStyle }))}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={draft.blush}
                  onChange={(e) => patch({ blush: e.target.checked })}
                  style={{ accentColor: 'var(--nc-brass)', width: 16, height: 16 }}
                />
                Soğuktan kızarmış yanak allığı
              </label>
            </>
          )}

          {tab === 'hat' && (
            <>
              <div>
                <div className="nc-label">Şapka &amp; Başlık ({AVATAR_STUDIO_CATALOG.hatStyles.length})</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.hatStyles, draft.hatStyle, (hatStyle) => patch({ hatStyle }))}
              </div>
              {renderSwatches('Şapka Rengi', AVATAR_STUDIO_CATALOG.clothingColors, draft.hatColor, (hatColor) => patch({ hatColor }))}
            </>
          )}

          {tab === 'outfit' && (
            <>
              <div>
                <div className="nc-label">Üst Kıyafet (14)</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.topStyles, draft.topStyle, (topStyle) => patch({ topStyle }))}
              </div>
              {renderSwatches('Üst Ana Renk', AVATAR_STUDIO_CATALOG.clothingColors, draft.topColor, (topColor) => patch({ topColor }))}
              {renderSwatches('Üst Detay Rengi', AVATAR_STUDIO_CATALOG.clothingColors, draft.topAccent, (topAccent) => patch({ topAccent }))}
              <div>
                <div className="nc-label">Alt Kıyafet (10)</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.bottomStyles, draft.bottomStyle, (bottomStyle) => patch({ bottomStyle }))}
              </div>
              {renderSwatches('Alt Renk', AVATAR_STUDIO_CATALOG.clothingColors, draft.bottomColor, (bottomColor) => patch({ bottomColor }))}
              {renderSwatches('Ayakkabı Rengi', AVATAR_STUDIO_CATALOG.clothingColors, draft.shoeColor, (shoeColor) => patch({ shoeColor }))}
              <div>
                <label htmlFor="nc-chibi-scale" className="nc-label">
                  Chibi Boyu: <span className="nc-mono">{draft.chibiScale.toFixed(2)}x</span>
                </label>
                <input
                  id="nc-chibi-scale"
                  type="range"
                  className="nc-range"
                  min={0.92}
                  max={1.08}
                  step={0.01}
                  value={draft.chibiScale}
                  style={{
                    ['--attr-min' as string]: 0.92,
                    ['--attr-max' as string]: 1.08,
                    ['--control-value' as string]: draft.chibiScale,
                  }}
                  onChange={(e) => patch({ chibiScale: Number(e.target.value) })}
                />
              </div>
            </>
          )}

          {tab === 'accessory' && (
            <>
              <div>
                <div className="nc-label">Gözlük ({AVATAR_STUDIO_CATALOG.glassesStyles.length})</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.glassesStyles, draft.glassesStyle, (glassesStyle) => patch({ glassesStyle }))}
              </div>
              <div>
                <div className="nc-label">Atkı &amp; Boyunluk ({AVATAR_STUDIO_CATALOG.scarfStyles.length})</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.scarfStyles, draft.scarfStyle, (scarfStyle) => patch({ scarfStyle }))}
              </div>
              {renderSwatches('Atkı Rengi', AVATAR_STUDIO_CATALOG.clothingColors, draft.scarfColor, (scarfColor) => patch({ scarfColor }))}
              <div>
                <div className="nc-label">Sırt Aksesuarı ({AVATAR_STUDIO_CATALOG.backAccessories.length})</div>
                {renderStyleGrid(AVATAR_STUDIO_CATALOG.backAccessories, draft.backAccessory, (backAccessory) => patch({ backAccessory }))}
              </div>
            </>
          )}

          {tab === 'pet' && (
            <>
              <div className="nc-grid-cards">
                {AVATAR_STUDIO_CATALOG.pets.map((pet) => (
                  <button
                    key={pet.id}
                    type="button"
                    className={`nc-btn ${draft.pet === pet.id ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                    style={{ minHeight: 54, justifyContent: 'flex-start', padding: '0 14px', gap: 10 }}
                    onClick={() => patch({ pet: pet.id })}
                  >
                    <span style={{ fontSize: 24 }}>{pet.icon}</span>
                    <span>{pet.label}</span>
                  </button>
                ))}
              </div>
              <div>
                <label htmlFor="nc-pet-name" className="nc-label">
                  Evcil Hayvan Adı
                </label>
                <input
                  id="nc-pet-name"
                  type="text"
                  maxLength={16}
                  className="nc-input"
                  placeholder="Örn: Pamuk, Boncuk, Kar"
                  value={draft.petName}
                  onChange={(e) => patch({ petName: e.target.value })}
                />
              </div>
            </>
          )}

          {tab === 'nametag' && (
            <>
              {renderSwatches('İsim Etiketi Rengi', AVATAR_STUDIO_CATALOG.nametagColors, draft.nametagColor, (nametagColor) => patch({ nametagColor }))}
              <div>
                <label htmlFor="nc-avatar-title-input" className="nc-label">
                  Ünvan
                </label>
                <input
                  id="nc-avatar-title-input"
                  type="text"
                  maxLength={28}
                  className="nc-input"
                  value={draft.title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
              </div>
              <div>
                <div className="nc-label">Hazır NilfCon Ünvanları</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {AVATAR_STUDIO_CATALOG.titles.map((title) => (
                    <button
                      key={title}
                      type="button"
                      className={`nc-btn nc-btn-sm ${draft.title === title ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                      onClick={() => patch({ title })}
                    >
                      {title}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="nc-modal-footer">
          <button
            type="button"
            className="nc-btn nc-btn-ghost"
            onClick={() => setAvatarModalOpen(false)}
          >
            Vazgeç
          </button>
          <button type="button" className="nc-btn nc-btn-primary" onClick={handleSave}>
            <Check size={15} />
            Kaydet &amp; Uygula
          </button>
        </div>
      </div>
    </div>
  );
};
