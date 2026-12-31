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
        s.mapOpen ||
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
    if (!clean) {
      inputRef.current?.blur();
      return;
    }
    getGameActions().onSendChat?.(clean, megaphoneArmed);
    if (megaphoneArmed) setMegaphoneArmed(false);
    setDraft('');
    inputRef.current?.blur();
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
          className={`nc-chat-pill ${unreadChatCount > 0 ? 'has-unread' : ''}`}
          onClick={toggleChatOpen}
          aria-label="Sohbeti aç"
          title="Meydan Sohbeti (Enter)"
        >
          <MessageSquare size={13} className="nc-chat-pill-icon" />
          <span className="nc-chat-pill-label">Sohbet</span>
          {unreadChatCount > 0 && (
            <span className="nc-chat-unread nc-mono">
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
          <div className="nc-chat-header-title">
            <MessageSquare size={12} color="var(--nc-brass)" />
            <span>Meydan Sohbeti</span>
          </div>
          <button
            type="button"
            className="nc-chat-collapse-btn"
            aria-label="Sohbeti küçült"
            title="Küçült"
            onClick={() => setChatOpen(false)}
          >
            <ChevronDown size={14} />
          </button>
        </header>

        <div ref={listRef} className="nc-chat-messages nc-scroll">
          {chatMessages.length === 0 ? (
            <div className="nc-chat-empty">
              Meydana hoş geldiniz. İlk selamı sen ver!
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
                    className="nc-chat-sender-dot"
                    style={{ background: msg.senderColor || '#D4A259' }}
                  />
                  <strong
                    className="nc-chat-sender-name"
                    style={{
                      color: msg.megaphone ? 'var(--nc-brass-bright)' : msg.senderColor || '#F4EFE6',
                    }}
                  >
                    {msg.megaphone && (
                      <Megaphone
                        size={10}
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
            className={`nc-chat-action-btn ${megaphoneArmed ? 'is-armed' : ''}`}
            title="Megafon duyuru modu"
            aria-label="Megafon duyuru modunu değiştir"
            aria-pressed={megaphoneArmed}
            onClick={() => setMegaphoneArmed(!megaphoneArmed)}
          >
            <Megaphone size={12} />
          </button>

          <input
            ref={inputRef}
            type="text"
            maxLength={220}
            className="nc-input nc-chat-input"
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
            className="nc-chat-send-btn"
            aria-label="Mesaj gönder"
            title="Gönder"
          >
            <Send size={12} />
          </button>
        </form>
      </section>
    </div>
  );
};
