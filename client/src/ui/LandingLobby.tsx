import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Sparkles, User } from 'lucide-react';
import type { PetType } from '@nilfcon/shared';
import { getGameActions, useGameStore } from '@/store/useGameStore';

const QUICK_TOP_COLORS = [
  { hex: '#2D5447', label: 'Çam Yeşili' },
  { hex: '#C24136', label: 'Kor Kızılı' },
  { hex: '#D4A259', label: 'Antik Pirinç' },
  { hex: '#34495E', label: 'Boğaz Laciverti' },
  { hex: '#6E473B', label: 'Kestane' },
  { hex: '#2C3038', label: 'Kömür' },
];

const QUICK_PETS: { id: PetType; icon: string; label: string }[] = [
  { id: 'none', icon: '∅', label: 'Yok' },
  { id: 'tekir', icon: '🐱', label: 'Tekir' },
  { id: 'sarman', icon: '🐈', label: 'Sarman' },
  { id: 'golden', icon: '🐕', label: 'Golden' },
  { id: 'husky', icon: '🐺', label: 'Husky' },
  { id: 'fox', icon: '🦊', label: 'Tilki' },
  { id: 'penguin', icon: '🐧', label: 'Penguen' },
];

export interface LandingLobbyProps {
  onJoin?: (payload: { password: string; nickname: string }) => void;
  onOpenAvatarStudio?: () => void;
}

export const LandingLobby: React.FC<LandingLobbyProps> = ({
  onJoin,
  onOpenAvatarStudio,
}) => {
  const nickname = useGameStore((s) => s.nickname);
  const avatar = useGameStore((s) => s.avatar);
  const authError = useGameStore((s) => s.authError);
  const isConnecting = useGameStore((s) => s.isConnecting);
  const setNickname = useGameStore((s) => s.setNickname);
  const updateAvatarPatch = useGameStore((s) => s.updateAvatarPatch);
  const setAuthError = useGameStore((s) => s.setAuthError);
  const setAvatarModalOpen = useGameStore((s) => s.setAvatarModalOpen);

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nickname.trim();
    const cleanPass = password.trim();

    if (!cleanPass) {
      setAuthError('Lütfen NilfCon giriş şifresini yazın.');
      return;
    }
    if (cleanName.length < 2) {
      setAuthError('Lütfen en az 2 karakterli bir takma ad girin.');
      return;
    }

    setAuthError(null);
    if (onJoin) {
      onJoin({ password: cleanPass, nickname: cleanName });
    } else {
      getGameActions().onJoinPlaza?.({
        password: cleanPass,
        nickname: cleanName,
        avatar,
      });
    }
  };

  const handleOpenStudio = () => {
    if (onOpenAvatarStudio) {
      onOpenAvatarStudio();
    } else {
      setAvatarModalOpen(true);
    }
  };

  return (
    <div className="nc-lobby" role="region" aria-label="NilfCon 2027 Giriş Ekranı">
      <form className="nc-lobby-card nc-scroll" onSubmit={handleSubmit} noValidate>
        <div className="nc-lobby-crest">
          <div className="nc-eyebrow">Kuzey–Boğaz Kış Festivali</div>
          <h1 className="nc-lobby-title">NilfCon · 2027</h1>
          <p className="nc-lobby-subtitle">Yılbaşı Meydanı &amp; Buluşma Alanı</p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label htmlFor="nc-lobby-password" className="nc-label">
              NilfCon Giriş Şifresi
            </label>
            <div style={{ position: 'relative' }}>
              <Lock
                size={15}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--nc-brass)',
                  pointerEvents: 'none',
                }}
              />
              <input
                id="nc-lobby-password"
                type={showPassword ? 'text' : 'password'}
                className="nc-input"
                style={{ paddingLeft: 34, paddingRight: 42 }}
                placeholder="Grup şifresini girin"
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (authError) setAuthError(null);
                }}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                onClick={() => setShowPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 6,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: 32,
                  height: 32,
                  border: 'none',
                  borderRadius: 6,
                  background: 'transparent',
                  color: 'var(--nc-text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="nc-lobby-nickname" className="nc-label">
              Takma Ad
            </label>
            <div style={{ position: 'relative' }}>
              <User
                size={15}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--nc-text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                id="nc-lobby-nickname"
                type="text"
                maxLength={20}
                className="nc-input"
                style={{ paddingLeft: 34 }}
                placeholder="Örn: Deniz, Kaan, Zeynep"
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  if (authError) setAuthError(null);
                }}
              />
            </div>
          </div>

          <div
            style={{
              padding: 12,
              borderRadius: 10,
              border: '1px solid var(--nc-border)',
              background: 'rgba(18, 21, 26, 0.72)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--nc-text-muted)' }}>
                Hızlı Stil Seçimi
              </span>
              <button
                type="button"
                className="nc-btn nc-btn-sm"
                onClick={handleOpenStudio}
              >
                <Sparkles size={13} />
                Avatar Stüdyosu
              </button>
            </div>

            <div>
              <div style={{ fontSize: 11, color: 'var(--nc-text-dim)', marginBottom: 6 }}>
                Kıyafet Rengi
              </div>
              <div className="nc-swatch-row">
                {QUICK_TOP_COLORS.map((c) => {
                  const active = avatar.topColor.toLowerCase() === c.hex.toLowerCase();
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      aria-label={`Kıyafet rengi ${c.label}`}
                      className={`nc-swatch ${active ? 'is-active' : ''}`}
                      style={{ background: c.hex }}
                      onClick={() => updateAvatarPatch({ topColor: c.hex })}
                    />
                  );
                })}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11, color: 'var(--nc-text-dim)', marginBottom: 6 }}>
                Evcil Hayvan
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {QUICK_PETS.map((pet) => {
                  const active = avatar.pet === pet.id;
                  return (
                    <button
                      key={pet.id}
                      type="button"
                      aria-label={`Evcil hayvan ${pet.label}`}
                      className={`nc-btn nc-btn-sm ${active ? 'nc-btn-active' : ''}`}
                      style={{ padding: '0 8px', minHeight: 28, fontSize: 11.5 }}
                      onClick={() => updateAvatarPatch({ pet: pet.id })}
                    >
                      <span>{pet.icon}</span>
                      <span>{pet.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {authError && (
            <div className="nc-error-box" role="alert">
              <span>{authError}</span>
            </div>
          )}

          <button
            type="submit"
            className="nc-btn nc-btn-primary"
            style={{ width: '100%', minHeight: 44, fontSize: 14.5 }}
            disabled={isConnecting}
          >
            {isConnecting ? 'Bağlanıyor…' : 'Meydana Gir'}
          </button>

          <p
            style={{
              margin: '2px 0 0',
              textAlign: 'center',
              fontSize: 11.5,
              color: 'var(--nc-text-dim)',
              fontStyle: 'italic',
            }}
          >
            Yalnızca NilfCon arkadaş grubuna özeldir.
          </p>
        </div>
      </form>
    </div>
  );
};
