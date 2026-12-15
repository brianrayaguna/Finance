import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { AnimatePresence, m as motion } from 'framer-motion';
import { ChevronDown, CircleAlert, CircleCheck, Lock, NotebookPen } from '../../lib/glyphs';
import { useTransformFrom } from '../../lib/motion';
import { useSubmitRef } from '../../lib/focus';
import { isImeComposing } from '../../lib/layers';
import type { DebtInfo } from '../../accounting/books';
import type { Account, JournalEntry } from '../../accounting/types';
import { formatDate, formatMoney } from '../../lib/format';
import { Badge, IconTile, Progress } from '../ui/primitives';

/** Plain Enter inside an INPUT submits (paired with Modal's Cmd/Ctrl+Enter handler). */
export function useEnterSubmit(fn: () => void, skip?: string) {
  const ref = useSubmitRef(fn);
  return (e: KeyboardEvent) => {
    if (isImeComposing(e) || e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const t = e.target as HTMLElement;
    if (t.tagName !== 'INPUT' || (skip && t.closest(skip))) return;
    e.preventDefault();
    ref.runFrom(t);
  };
}

/** Runs `reset` when a persistently mounted modal opens or its target props change while open. */
export function useResetOnOpen(open: boolean, deps: readonly unknown[], reset: () => void) {
  const prev = useRef({ open, deps });
  useLayoutEffect(() => {
    const opening = open && !prev.current.open;
    const changed = deps.some((d, i) => d !== prev.current.deps[i]);
    prev.current = { open, deps };
    if (open && (opening || changed)) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ...deps]);
}

export function LockNote({ lockDate, subject }: { lockDate: string; subject: string }) {
  return (
    <div className="lock-note" role="status">
      <Lock aria-hidden />
      <span>
        Periode sampai <strong>{formatDate(lockDate, 'long')}</strong> sudah dikunci, jadi {subject} ini hanya dapat dilihat. Buka kunci di Pengaturan › Umum › Tutup buku untuk mengubahnya.
      </span>
    </div>
  );
}

export function DebtMiniCard({ debt, remaining }: { debt: DebtInfo; remaining: number }) {
  const tf = useTransformFrom();
  const isPayable = debt.kind === 'payable';
  const tone = isPayable ? 'var(--tone-payable)' : 'var(--tone-receivable)';
  const settled = debt.paid + debt.writtenOff;
  return (
    <motion.div
      className="debt-mini"
      initial={{ opacity: 0, transform: tf('translateY(-4px)', 'translateY(0px)') }}
      animate={{ opacity: 1, transform: 'translateY(0px)' }}
    >
      <IconTile icon={isPayable ? 'handshake' : 'hand-coins'} color={debt.status === 'overdue' ? 'var(--neg)' : tone} size="sm" />
      <div className="grow">
        <div className="row gap-2">
          <strong className="truncate">{debt.tx.contact}</strong>
          {debt.status === 'overdue' && <Badge tone="neg">Lewat jatuh tempo</Badge>}
          {debt.status === 'due_soon' && <Badge tone="warn">Segera jatuh tempo</Badge>}
        </div>
        <div className="muted fs-xs" title={debt.tx.dueDate ? `Jatuh tempo ${formatDate(debt.tx.dueDate, 'long')}` : undefined}>
          Pokok {formatMoney(debt.tx.amount)}, terbayar {formatMoney(settled)}
        </div>
        <div className="mt-2">
          <Progress value={debt.tx.amount ? settled / debt.tx.amount : 0} thin label="Porsi terbayar" color={tone} />
        </div>
      </div>
      <div className="col items-end">
        <span className="muted fs-xs">Sisa</span>
        <strong className="num">{formatMoney(remaining)}</strong>
      </div>
    </motion.div>
  );
}

export function JournalPreview({
  open,
  onToggle,
  preview,
  accounts,
}: {
  open: boolean;
  onToggle: () => void;
  preview: JournalEntry | null;
  accounts: Account[];
}) {
  const tf = useTransformFrom();
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return (
    <div className={`jpreview${open ? ' open' : ''}`}>
      <button type="button" className="jp-head" onClick={onToggle} aria-expanded={open}>
        <NotebookPen size={15} />
        <span>Jurnal otomatis</span>
        {preview ? (
          <Badge tone="pos" icon={CircleCheck}>
            Seimbang
          </Badge>
        ) : (
          <Badge icon={CircleAlert}>Belum lengkap</Badge>
        )}
        <ChevronDown size={15} className="jp-chev" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, transform: tf('translateY(-4px)', 'translateY(0px)') }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
          >
            <div className="jp-body">
              {preview ? (
                <table className="jp-table">
                  <thead>
                    <tr>
                      <th>Akun</th>
                      <th className="r">Debit</th>
                      <th className="r">Kredit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.lines.map((l, i) => {
                      const a = byId.get(l.accountId);
                      return (
                        <tr key={i}>
                          <td className={l.credit ? 'jp-acc jp-cr' : 'jp-acc'}>
                            <span className="code">{a?.code}</span> {a?.name}
                          </td>
                          <td className="r num money-val">{l.debit ? formatMoney(l.debit, { symbol: false }) : ''}</td>
                          <td className="r num money-val">{l.credit ? formatMoney(l.credit, { symbol: false }) : ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="muted fs-sm jp-empty">Lengkapi nominal dan akun untuk melihat jurnal.</div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
