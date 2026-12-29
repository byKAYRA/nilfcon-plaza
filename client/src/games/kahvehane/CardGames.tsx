import React, { useEffect, useState } from 'react';

type CardSuit = 'spades' | 'hearts' | 'diamonds' | 'clubs';

interface PlayingCard {
  id: string;
  suit: CardSuit;
  rank: number;
}

interface CardSeatView {
  seatIndex: number;
  occupied: boolean;
  playerId: string | null;
  name: string | null;
  connected: boolean;
  disconnectedAtMs: number | null;
  cardCount: number;
  isTurn: boolean;
  score: number;
  lastRoundDelta: number;
  capturedCount: number;
  pistiCount: number;
  jackPistiCount: number;
  tricksWon: number;
  bid: number | null;
  isBidder: boolean;
}

interface TrickCard {
  seatIndex: number;
  playerName: string;
  card: PlayingCard;
}

export interface CardClientState {
  tableId: string;
  gameType: 'pisti' | 'batak';
  label?: string;
  status: 'waiting' | 'playing' | 'finished';
  phase: 'waiting' | 'bidding' | 'choose_trump' | 'playing' | 'round_end' | 'finished';
  roundNumber: number;
  seatIndex: number | null;
  turnSeat: number;
  isMyTurn: boolean;
  deckCount: number;
  myHand: PlayingCard[];
  legalCardIds: string[];
  seats: CardSeatView[];
  lastAction: string;
  winnerText: string | null;
  // Pişti
  centerCount: number;
  centerTopCard: PlayingCard | null;
  lastPistiEvent: { seatIndex: number; playerName: string; isJack: boolean; points: number; ts: number } | null;
  // Batak
  highestBid: number;
  bidderSeat: number | null;
  trumpSuit: CardSuit | null;
  currentTrick: TrickCard[];
}

export interface CardGamesProps {
  state: Record<string, unknown> | null;
  playerId: string | null;
  tableId: string;
  gameType: 'pisti' | 'batak';
  onAction: (payload: Record<string, unknown>) => void;
  onLeave: () => void;
}

const SUIT_SYMBOL: Record<CardSuit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

const SUIT_LABEL: Record<CardSuit, string> = {
  spades: 'Maça',
  hearts: 'Kupa',
  diamonds: 'Karo',
  clubs: 'Sinek',
};

const SUIT_COLOR: Record<CardSuit, string> = {
  spades: '#1A1D22',
  clubs: '#1A1D22',
  hearts: '#C24136',
  diamonds: '#C24136',
};

function rankText(rank: number): string {
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  return String(rank);
}

const CardBackSvg: React.FC<{ width?: number; height?: number }> = ({ width = 62, height = 88 }) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 64 90"
    style={{ filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.45))', flexShrink: 0 }}
  >
    <rect x="1" y="1" width="62" height="88" rx="7" fill="#F4EFE6" stroke="#D4A259" strokeWidth="1.5" />
    <rect x="5" y="5" width="54" height="80" rx="5" fill="#7D2922" />
    <rect x="9" y="9" width="46" height="72" rx="3" fill="none" stroke="#D4A259" strokeWidth="1.2" strokeDasharray="3 2" />
    <circle cx="32" cy="45" r="11" fill="none" stroke="#D4A259" strokeWidth="1.5" />
    <path d="M32 34 L38 45 L32 56 L26 45 Z" fill="#D4A259" opacity="0.85" />
  </svg>
);

const PlayingCardSvg: React.FC<{
  card: PlayingCard;
  width?: number;
  height?: number;
  disabled?: boolean;
  highlight?: boolean;
}> = ({ card, width = 68, height = 96, disabled = false, highlight = false }) => {
  const color = SUIT_COLOR[card.suit];
  const r = rankText(card.rank);
  const sym = SUIT_SYMBOL[card.suit];

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 68 96"
      aria-label={`${SUIT_LABEL[card.suit]} ${r}`}
      style={{
        filter: highlight
          ? 'drop-shadow(0 8px 16px rgba(212, 162, 89, 0.55))'
          : 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.42))',
        opacity: disabled ? 0.45 : 1,
        flexShrink: 0,
      }}
    >
      <rect
        x="1.5"
        y="1.5"
        width="65"
        height="93"
        rx="8"
        fill="#FBF7EF"
        stroke={highlight ? '#D4A259' : 'rgba(30, 35, 42, 0.35)'}
        strokeWidth={highlight ? 2.5 : 1.5}
      />
      {/* Top-left index */}
      <text x="9" y="18" fontSize="14" fontWeight="800" fontFamily="Plus Jakarta Sans, sans-serif" fill={color}>
        {r}
      </text>
      <text x="9" y="30" fontSize="12" fill={color}>
        {sym}
      </text>

      {/* Center pip */}
      <text
        x="34"
        y="57"
        textAnchor="middle"
        fontSize={card.rank >= 11 ? 30 : 32}
        fontWeight="700"
        fontFamily="Fraunces, Georgia, serif"
        fill={color}
      >
        {card.rank >= 11 ? `${r}${sym}`.slice(0, 1) : sym}
      </text>
      {card.rank >= 11 && (
        <text x="34" y="72" textAnchor="middle" fontSize="14" fill={color}>
          {sym}
        </text>
      )}

      {/* Bottom-right inverted index */}
      <g transform="rotate(180 34 48)">
        <text x="9" y="18" fontSize="14" fontWeight="800" fontFamily="Plus Jakarta Sans, sans-serif" fill={color}>
          {r}
        </text>
        <text x="9" y="30" fontSize="12" fill={color}>
          {sym}
        </text>
      </g>
    </svg>
  );
};

export const CardGames: React.FC<CardGamesProps> = ({
  state: rawState,
  playerId,
  gameType,
  onAction,
  onLeave,
}) => {
  const state = rawState as unknown as CardClientState | null;
  const [pistiFlash, setPistiFlash] = useState<string | null>(null);

  useEffect(() => {
    if (!state?.lastPistiEvent) return;
    const ev = state.lastPistiEvent;
    if (Date.now() - ev.ts > 4500) return;
    setPistiFlash(
      ev.isJack
        ? `VALE PİŞTİSİ! ${ev.playerName} (+${ev.points})`
        : `PİŞTİ! ${ev.playerName} (+${ev.points})`
    );
    const timer = window.setTimeout(() => setPistiFlash(null), 2600);
    return () => window.clearTimeout(timer);
  }, [state?.lastPistiEvent?.ts]);

  if (!state) {
    return (
      <div style={{ padding: 32, textAlign: 'center', color: 'var(--nc-text-muted)' }}>
        {gameType === 'batak' ? 'Batak masası hazırlanıyor...' : 'Pişti masası hazırlanıyor...'}
      </div>
    );
  }

  const occupied = state.seats.filter((s) => s.occupied);
  const canStart =
    gameType === 'batak' ? occupied.length === 4 : occupied.length === 2 || occupied.length === 4;
  const legalSet = new Set(state.legalCardIds ?? []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
      {/* Live Scoreboard Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          borderRadius: 10,
          background: 'rgba(20, 23, 28, 0.74)',
          border: '1px solid rgba(212, 162, 89, 0.28)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {state.seats.map((s) => {
            const isMe = s.playerId === playerId;
            return (
              <div
                key={s.seatIndex}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 12,
                  background: s.isTurn
                    ? 'rgba(212, 162, 89, 0.25)'
                    : s.occupied
                      ? 'rgba(45, 84, 71, 0.26)'
                      : 'rgba(244, 239, 230, 0.05)',
                  border: s.isTurn ? '1px solid #D4A259' : '1px solid rgba(244, 239, 230, 0.14)',
                  color: s.occupied ? 'var(--nc-text)' : 'var(--nc-text-dim)',
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: !s.occupied ? '#5A5E66' : s.connected ? '#4CA97D' : '#C24136',
                  }}
                />
                <span style={{ fontWeight: isMe ? 700 : 600 }}>
                  {s.occupied ? `${s.name}${isMe ? ' (Sen)' : ''}` : `Koltuk ${s.seatIndex + 1} Boş`}
                </span>
                {s.occupied && !s.connected && (
                  <span style={{ fontSize: 10, color: '#F6B8B2', fontWeight: 700 }}>90sn</span>
                )}
                {s.occupied && gameType === 'pisti' && state.status !== 'waiting' && (
                  <span className="nc-mono" style={{ fontSize: 11, color: '#D4A259' }}>
                    {s.score}p · {s.capturedCount}k
                  </span>
                )}
                {s.occupied && gameType === 'batak' && state.status !== 'waiting' && (
                  <span className="nc-mono" style={{ fontSize: 11, color: '#D4A259' }}>
                    {s.score}p · {s.tricksWon}el{s.isBidder ? ` (İ:${state.highestBid})` : ''}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Batak Trump & Bid Pill */}
        {gameType === 'batak' && state.status === 'playing' && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {state.highestBid > 0 && (
              <span className="nc-badge" style={{ minHeight: 28, fontSize: 11.5 }}>
                İhale: <strong className="nc-mono">{state.highestBid}</strong>
              </span>
            )}
            {state.trumpSuit && (
              <span
                className="nc-badge"
                style={{
                  minHeight: 28,
                  fontSize: 12,
                  borderColor: '#D4A259',
                  color: state.trumpSuit === 'hearts' || state.trumpSuit === 'diamonds' ? '#F6B8B2' : '#F4EFE6',
                }}
              >
                Koz: {SUIT_SYMBOL[state.trumpSuit]} {SUIT_LABEL[state.trumpSuit]}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Waiting Lobby */}
      {state.status === 'waiting' && (
        <div
          style={{
            padding: 28,
            borderRadius: 14,
            background: 'radial-gradient(circle at 50% 35%, #234F40 0%, #122921 100%)',
            border: '2px solid rgba(212, 162, 89, 0.4)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div className="nc-eyebrow">
            {gameType === 'batak' ? 'İhaleli Batak · 4 Gerçek Oyuncu' : 'Klasik Pişti · 2 veya 4 Gerçek Oyuncu'}
          </div>
          <h3 className="nc-display" style={{ margin: 0, fontSize: 'clamp(22px, 4vw, 30px)', textWrap: 'balance' }}>
            {canStart ? 'Kart Masası Hazır!' : 'Arkadaşını Bekle'}
          </h3>
          <p style={{ margin: 0, maxWidth: 480, fontSize: 13.5, color: '#D6D0C4', lineHeight: 1.5 }}>
            {gameType === 'batak'
              ? '4 gerçek arkadaşla 5-13 ihale, koz seçimi, renk takip ve büyütme kurallı Batak. Yapay zeka bot yoktur!'
              : 'Vale süpürme, Pişti (+10), Vale Pişti (+20), 2♣ (+2), 10♦ (+3), A/J (+1) ve kart fazlası (+3). Yapay zeka bot yoktur!'}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              disabled={!canStart}
              style={{ minHeight: 44, padding: '0 22px' }}
              onClick={() => onAction({ type: 'start' })}
            >
              Oyunu Başlat ({occupied.length}/{gameType === 'batak' ? 4 : '2 veya 4'})
            </button>
            <button type="button" className="nc-btn nc-btn-ghost" style={{ minHeight: 44 }} onClick={onLeave}>
              Masadan Kalk
            </button>
          </div>
        </div>
      )}

      {/* Active Green Baize Felt Table */}
      {state.status !== 'waiting' && (
        <>
          <div
            style={{
              position: 'relative',
              minHeight: 220,
              borderRadius: 16,
              background:
                'radial-gradient(circle at 50% 45%, #285747 0%, #19392E 70%, #10241D 100%)',
              border: '4px solid #6E4728',
              boxShadow:
                'inset 0 6px 28px rgba(0, 0, 0, 0.48), inset 0 0 0 2px rgba(212, 162, 89, 0.25), 0 10px 26px rgba(0, 0, 0, 0.5)',
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 14,
            }}
          >
            {/* Pişti Flash Banner */}
            {pistiFlash && (
              <div
                style={{
                  position: 'absolute',
                  top: 14,
                  zIndex: 12,
                  padding: '8px 20px',
                  borderRadius: 999,
                  background: '#D4A259',
                  color: '#14171C',
                  fontFamily: 'var(--nc-font-display)',
                  fontSize: 18,
                  fontWeight: 800,
                  boxShadow: '0 8px 26px rgba(212, 162, 89, 0.55)',
                }}
              >
                {pistiFlash}
              </div>
            )}

            {/* PİŞTİ CENTER */}
            {gameType === 'pisti' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 28, flexWrap: 'wrap', justifyContent: 'center' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <div style={{ position: 'relative', width: 64, height: 90 }}>
                    {state.deckCount > 0 ? (
                      <CardBackSvg width={62} height={88} />
                    ) : (
                      <div
                        style={{
                          width: 62,
                          height: 88,
                          borderRadius: 8,
                          border: '1.5px dashed rgba(244,239,230,0.3)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 11,
                          color: 'rgba(244,239,230,0.5)',
                        }}
                      >
                        Bitti
                      </div>
                    )}
                  </div>
                  <span className="nc-mono" style={{ fontSize: 11.5, color: '#D4A259' }}>
                    Deste: {state.deckCount}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <div style={{ position: 'relative', width: 78, height: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {state.centerCount > 1 && (
                      <div style={{ position: 'absolute', transform: 'translate(-5px, -3px) rotate(-4deg)', opacity: 0.9 }}>
                        <CardBackSvg width={66} height={94} />
                      </div>
                    )}
                    {state.centerTopCard ? (
                      <div style={{ position: 'relative', zIndex: 2 }}>
                        <PlayingCardSvg card={state.centerTopCard} width={68} height={96} />
                      </div>
                    ) : (
                      <div
                        style={{
                          width: 68,
                          height: 96,
                          borderRadius: 8,
                          border: '2px dashed rgba(212, 162, 89, 0.4)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 11,
                          color: 'rgba(244,239,230,0.6)',
                        }}
                      >
                        Yer Boş
                      </div>
                    )}
                  </div>
                  <span className="nc-mono" style={{ fontSize: 11.5, color: '#F4EFE6' }}>
                    Yerde: {state.centerCount} kart
                  </span>
                </div>
              </div>
            )}

            {/* BATAK BIDDING */}
            {gameType === 'batak' && state.phase === 'bidding' && (
              <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 480 }}>
                <div className="nc-eyebrow">İhale Aşaması</div>
                <div style={{ fontSize: 14, color: '#F4EFE6' }}>
                  {state.isMyTurn
                    ? 'Teklifini ver (5–13) veya Pas geç:'
                    : 'Diğer oyuncunun teklifi bekleniyor...'}
                </div>
                {state.isMyTurn && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                    {[5, 6, 7, 8, 9, 10, 11, 12, 13].map((b) => (
                      <button
                        key={b}
                        type="button"
                        className="nc-btn nc-btn-primary nc-mono"
                        disabled={b <= state.highestBid}
                        style={{ minWidth: 44, minHeight: 44, padding: 0 }}
                        onClick={() => onAction({ type: 'bid', bid: b })}
                      >
                        {b}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="nc-btn nc-btn-ghost"
                      style={{ minHeight: 44, padding: '0 16px' }}
                      onClick={() => onAction({ type: 'bid', bid: 'pass' })}
                    >
                      Pas
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* BATAK CHOOSE TRUMP */}
            {gameType === 'batak' && state.phase === 'choose_trump' && (
              <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="nc-eyebrow">Koz Seçimi (İhale: {state.highestBid})</div>
                {state.isMyTurn ? (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {(['spades', 'hearts', 'diamonds', 'clubs'] as CardSuit[]).map((suit) => (
                      <button
                        key={suit}
                        type="button"
                        className="nc-btn"
                        style={{
                          minHeight: 54,
                          minWidth: 96,
                          fontSize: 16,
                          background: '#F4EFE6',
                          color: SUIT_COLOR[suit],
                          border: '2px solid #D4A259',
                        }}
                        onClick={() => onAction({ type: 'choose_trump', suit })}
                      >
                        <span style={{ fontSize: 22 }}>{SUIT_SYMBOL[suit]}</span> {SUIT_LABEL[suit]}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 14, color: '#D6D0C4' }}>İhaleyi alan oyuncu koz rengini seçiyor...</div>
                )}
              </div>
            )}

            {/* BATAK CENTER TRICK */}
            {gameType === 'batak' && state.phase === 'playing' && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                  minHeight: 112,
                }}
              >
                {state.currentTrick.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'rgba(244,239,230,0.65)' }}>
                    Yeni el — ilk kartı bekliyor...
                  </div>
                ) : (
                  state.currentTrick.map((tc) => (
                    <div
                      key={tc.card.id}
                      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}
                    >
                      <PlayingCardSvg card={tc.card} width={64} height={90} />
                      <span style={{ fontSize: 11, color: '#E2DCCF', fontWeight: 600 }}>{tc.playerName}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Round End / Winner Banner */}
            {state.status === 'finished' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 10,
                  zIndex: 15,
                  borderRadius: 12,
                  background: 'rgba(20, 23, 28, 0.92)',
                  border: '2px solid #D4A259',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  padding: 16,
                  textAlign: 'center',
                }}
              >
                <div className="nc-eyebrow">EL SONUCU</div>
                <div className="nc-display" style={{ fontSize: 'clamp(22px, 4vw, 30px)', fontWeight: 700 }}>
                  {state.winnerText}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  {state.seats
                    .filter((s) => s.occupied)
                    .map((s) => (
                      <span
                        key={s.seatIndex}
                        className="nc-badge nc-mono"
                        style={{
                          fontSize: 11.5,
                          color: s.lastRoundDelta < 0 ? '#F6B8B2' : '#E5BE7E',
                        }}
                      >
                        {s.name}: {s.lastRoundDelta >= 0 ? `+${s.lastRoundDelta}` : s.lastRoundDelta} (Toplam {s.score})
                      </span>
                    ))}
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
                  <button
                    type="button"
                    className="nc-btn nc-btn-primary"
                    style={{ minHeight: 44 }}
                    onClick={() => onAction({ type: 'next_round' })}
                  >
                    Sonraki El
                  </button>
                  <button
                    type="button"
                    className="nc-btn"
                    style={{ minHeight: 44 }}
                    onClick={() => onAction({ type: 'rematch' })}
                  >
                    Skoru Sıfırla &amp; Yeniden
                  </button>
                  <button type="button" className="nc-btn nc-btn-ghost" style={{ minHeight: 44 }} onClick={onLeave}>
                    Masadan Kalk
                  </button>
                </div>
              </div>
            )}

            <div style={{ fontSize: 12, color: '#E2DCCF', textAlign: 'center' }}>{state.lastAction}</div>
          </div>

          {/* Player Fanning Hand */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
              <span style={{ color: state.isMyTurn ? '#E5BE7E' : 'var(--nc-text-muted)', fontWeight: 600 }}>
                {state.isMyTurn && state.phase === 'playing'
                  ? 'Sıra sende — oynamak istediğin karta dokun!'
                  : 'Elin:'}
              </span>
              {gameType === 'batak' && state.phase === 'playing' && (
                <span style={{ fontSize: 11, color: 'var(--nc-text-dim)' }}>
                  Yalnızca kurallara uygun kartlar aktif
                </span>
              )}
            </div>

            <div
              role="region"
              aria-label="Elindeki kartlar"
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                flexWrap: 'wrap',
                gap: gameType === 'batak' ? 4 : 10,
                padding: '10px 6px 4px',
                minHeight: 112,
              }}
            >
              {state.myHand.map((card) => {
                const canPlay = state.isMyTurn && state.phase === 'playing' && legalSet.has(card.id);
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={!canPlay}
                    onClick={() => onAction({ type: 'play_card', cardId: card.id })}
                    style={{
                      padding: 0,
                      border: 'none',
                      background: 'transparent',
                      cursor: canPlay ? 'pointer' : 'default',
                      transform: canPlay ? 'translateY(-4px)' : 'none',
                      transition: 'transform 130ms ease',
                      marginLeft: gameType === 'batak' ? -6 : 0,
                      marginRight: gameType === 'batak' ? -6 : 0,
                    }}
                  >
                    <PlayingCardSvg
                      card={card}
                      width={gameType === 'batak' ? 58 : 72}
                      height={gameType === 'batak' ? 84 : 102}
                      disabled={state.phase === 'playing' && state.isMyTurn && !canPlay}
                      highlight={canPlay}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
