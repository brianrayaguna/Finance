import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleCheck, Settings, X } from '../../lib/glyphs';
import { useReminders, type Reminder } from '../../hooks/useReminders';
import { markReminderRead, useUI } from '../../store/ui';
import { DialogSurface } from '../ui/Modal';
import { IconTile } from '../ui/primitives';

export function NotificationsSheet() {
  const open = useUI((s) => s.notificationsOpen);
  const setOpen = useUI((s) => s.setNotificationsOpen);
  const { items, unreadItems } = useReminders();
  const unreadIds = useMemo(() => new Set(unreadItems.map((r) => r.id)), [unreadItems]);
  const unreadCount = unreadIds.size;
  const nav = useNavigate();

  const close = () => setOpen(false);
  const markAllRead = () => {
    for (const r of items) markReminderRead(r.id);
  };
  const openReminder = (r: Reminder) => {
    markReminderRead(r.id);
    close();
    nav(r.to);
  };

  return (
    <DialogSurface
      open={open}
      onClose={close}
      dialogClassName="modal-dialog mn-full-sheet-dlg"
      panelClassName="modal mn-full-sheet"
      ariaLabel="Notifikasi"
    >
      <header className="mn-fs-head">
        <button
          type="button"
          className="mn-fs-icon-btn"
          onClick={() => {
            close();
            nav('/pengaturan/preferensi');
          }}
          aria-label="Pengaturan notifikasi"
        >
          <Settings aria-hidden />
        </button>
        <h2 className="mn-fs-title">Notifikasi</h2>
        <button type="button" className="mn-fs-icon-btn" onClick={close} aria-label="Tutup notifikasi">
          <X aria-hidden />
        </button>
      </header>

      <div className="mn-fs-body">
        {items.length === 0 ? (
          <div className="mn-notif-empty">
            <span className="mn-notif-empty-ico" aria-hidden>
              <CircleCheck />
            </span>
            <strong>Semua beres!</strong>
            <p>Belum ada notifikasi baru. Tagihan, anggaran, dan kesehatan buku Anda terpantau aman.</p>
          </div>
        ) : (
          <>
            {unreadCount > 0 && (
              <div className="mn-notif-bar">
                <span className="mn-notif-bar-lbl">{unreadCount} belum dibaca</span>
                <button type="button" className="rem-mark-all" onClick={markAllRead}>
                  Tandai semua dibaca
                </button>
              </div>
            )}
            <ul className="mn-notif-list" role="list">
              {items.map((r) => {
                const unread = unreadIds.has(r.id);
                const color = r.tone === 'neg' ? 'var(--neg)' : 'var(--warn)';
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      className={`mn-notif-row${unread ? ' is-unread' : ''}`}
                      onClick={() => openReminder(r)}
                    >
                      <IconTile icon={r.icon} color={color} size="sm" />
                      <span className="rem-item-body">
                        <span className="rem-item-title">{r.title}</span>
                        <span className="rem-item-meta">
                          <span className="money-val">{r.detail}</span>
                          {r.when && <span className={`rem-item-when ${r.tone}`}>{r.when}</span>}
                        </span>
                      </span>
                      {unread && <span className="rem-unread-dot" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </DialogSurface>
  );
}
