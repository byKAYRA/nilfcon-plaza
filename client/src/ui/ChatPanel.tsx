import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Megaphone, MessageSquare, Send } from 'lucide-react';
import { getGameActions, useGameStore } from '@/store/useGameStore';

const QUICK_EMOJIS = ['🎉', '❤️', '😂', '🥂', '🔥', '❄️', '👏'];

export const ChatPanel: React.FC = () => {
  const chatMessages = useGameStore((s) => s.chatMessages);
  const unreadChatCount = useGameStore((s) => s.unreadChatCount);
  const chatOpen = useGameStore((s) => s.chatOpen);
  const megaphoneArmed = useGameStore((s) => s.megaphoneArmed);
  const setChatOpen = useGameStore((s) => s.setChatOpen);
  const toggleChatOpen = useGameStore((s) => s.toggleChatOpen);
  const setMegaphoneArmed = useGameStore((s) => s.setMegaphoneArmed);

  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Auto-scroll to newest global message
  useEffect(() => {
    if (!chatOpen || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [chatMessages.length, chatOpen]);

  // Enter opens & focuses global chat when not typing in another field or inside a modal/minigame
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      const s = useGameStore.getState();
      if (
        s.inventoryOpen ||
        s.avatarModalOpen ||
        s.settingsOpen ||
        s.activeGameModal !== null ||
        s.isDjPanelOpen ||
        s.active3DGame !== null
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      setChatOpen(true);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setChatOpen]);

  const sendMessage = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    getGameActions().onSendChat?.(clean, megaphoneArmed);
    if (megaphoneArmed) setMegaphoneArmed(false);
    setDraft('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(draft);
  };

  if (!chatOpen) {
    return (
      <div className="nc-chat-wrap">
        <button
          type="button"
          className="nc-btn nc-btn-ghost"
          style={{
            position: 'relative',
            borderRadius: 999,
            padding: '0 14px',
            minHeight: 38,
            borderColor: unreadChatCount > 0 ? 'var(--nc-brass)' : 'var(--nc-border-strong)',
          }}
          onClick={toggleChatOpen}
          aria-label="Sohbeti aç"
        >
          <MessageSquare size={15} color="var(--nc-brass)" />
          <span>Sohbet</span>
          {unreadChatCount > 0 && (
            <span
              className="nc-mono"
              style={{
                minWidth: 18,
                height: 18,
                padding: '0 5px',
                borderRadius: 999,
                background: 'var(--nc-crimson)',
                color: '#f4efe6',
                fontSize: 10.5,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {unreadChatCount > 99 ? '99+' : unreadChatCount}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="nc-chat-wrap">
      <section className="nc-chat-panel" aria-label="Genel Sohbet">
        <header className="nc-chat-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <MessageSquare size={13} color="var(--nc-brass)" />
            <span>Meydan Sohbeti</span>
          </div>
          <button
            type="button"
            aria-label="Sohbeti küçült"
            onClick={() => setChatOpen(false)}
            style={{
              width: 26,
              height: 24,
              border: 'none',
              borderRadius: 5,
              background: 'transparent',
              color: 'var(--nc-text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <ChevronDown size={15} />
          </button>
        </header>

        <div ref={listRef} className="nc-chat-messages nc-scroll">
          {chatMessages.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--nc-text-dim)', fontStyle: 'italic' }}>
              NilfCon meydanına hoş geldiniz. İlk selamı sen ver!
            </div>
          ) : (
            chatMessages.map((msg) => {
              if (msg.isSystem) {
                return (
                  <div key={msg.id} className="nc-chat-msg is-system">
                    {msg.text}
                  </div>
                );
              }
              return (
                <div
                  key={msg.id}
                  className={`nc-chat-msg ${msg.megaphone ? 'is-megaphone' : ''}`}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: msg.senderColor || '#D4A259',
                      marginRight: 5,
                      verticalAlign: 'middle',
                    }}
                  />
                  <strong
                    style={{
                      color: msg.megaphone ? 'var(--nc-brass-bright)' : msg.senderColor || '#F4EFE6',
                      marginRight: 5,
                    }}
                  >
                    {msg.megaphone && (
                      <Megaphone
                        size={11}
                        style={{ display: 'inline', marginRight: 3, verticalAlign: '-1px' }}
                      />
                    )}
                    {msg.senderName}:
                  </strong>
                  <span>{msg.text}</span>
                </div>
              );
            })
          )}
        </div>

        <div className="nc-chat-emojis" aria-label="Hızlı emojiler">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="nc-chat-emoji-btn"
              onClick={() => sendMessage(emoji)}
              title={`${emoji} gönder`}
            >
              {emoji}
            </button>
          ))}
        </div>

        <form className="nc-chat-input-row" onSubmit={handleSubmit}>
          <button
            type="button"
            className={`nc-btn nc-btn-sm ${megaphoneArmed ? 'nc-btn-primary' : 'nc-btn-ghost'}`}
            style={{ minWidth: 32, padding: '0 7px', minHeight: 34 }}
            title="Megafon duyuru modu"
            aria-label="Megafon duyuru modunu değiştir"
            aria-pressed={megaphoneArmed}
            onClick={() => setMegaphoneArmed(!megaphoneArmed)}
          >
            <Megaphone size={13} />
          </button>

          <input
            ref={inputRef}
            type="text"
            maxLength={220}
            className="nc-input"
            style={{ minHeight: 34, padding: '5px 10px', fontSize: 12.5 }}
            placeholder={megaphoneArmed ? 'Megafon duyurusu…' : 'Mesaj yaz… (Enter)'}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                (e.target as HTMLInputElement).blur();
              }
            }}
          />

          <button
            type="submit"
            className="nc-btn nc-btn-primary nc-btn-sm"
            style={{ minWidth: 34, padding: '0 9px', minHeight: 34 }}
            aria-label="Mesaj gönder"
          >
            <Send size={13} />
          </button>
        </form>
      </section>
    </div>
  );
};
