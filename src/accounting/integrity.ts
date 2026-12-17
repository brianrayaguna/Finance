/*
 * Pemeriksaan integritas buku.
 * Mesin jurnal menolak transaksi yang cacat (akun hilang, jurnal tidak seimbang) agar buku besar
 * selalu seimbang. Modul ini melaporkan transaksi yang ditolak itu beserta kejanggalan lain
 * (pembayaran yatim, pembayaran melebihi pokok, nomor bukti ganda, aset tidak valid) supaya
 * pengguna bisa memperbaikinya — tidak ada yang hilang diam-diam.
 */
import { SUBTYPE_META } from './coa';
import { getBooks } from './books';
import { journalizeTx, TX_META } from './engine';
import { computeStock } from './stock';
import type { Account, AppData, Transaction } from './types';
import { formatDate, formatMoney, isZero, round2 } from '../lib/format';

export type IssueLevel = 'error' | 'warn';

export interface IntegrityIssue {
  level: IssueLevel;
  code: string;
  message: string;
  txId?: string;
  assetId?: string;
  stockMoveId?: string;
  stockItemId?: string;
  ref?: string;
}

const PAYMENT_TYPES = new Set(['payable_pay', 'receivable_collect', 'receivable_writeoff']);

function whyNotJournalized(t: Transaction, has: (id?: string) => boolean): string {
  if (t.type === 'journal') {
    const lines = (t.lines ?? []).filter((l) => (l.debit || 0) || (l.credit || 0));
    if (lines.some((l) => !has(l.accountId))) return 'memakai akun yang sudah tidak ada';
    const d = round2(lines.reduce((s, l) => s + Math.abs(l.debit || 0), 0));
    const c = round2(lines.reduce((s, l) => s + Math.abs(l.credit || 0), 0));
    if (!isZero(d - c)) return `tidak seimbang (debit ${formatMoney(d)} vs kredit ${formatMoney(c)})`;
    return 'kurang dari dua baris bernominal';
  }
  const refs = [t.accountId, t.toAccountId, t.categoryId].filter(Boolean) as string[];
  if (refs.some((id) => !has(id))) return 'memakai akun atau kategori yang sudah tidak ada';
  if (!(Math.abs(t.amount || 0) > 0) && !(t.fee || t.interest)) return 'nominalnya nol';
  return 'datanya tidak lengkap';
}

const cache = new WeakMap<AppData, IntegrityIssue[]>();

/** Hasil di-cache per objek data (data tidak pernah dimutasi — setiap perubahan membuat objek baru). */
export function checkIntegrity(data: AppData): IntegrityIssue[] {
  const hit = cache.get(data);
  if (hit) return hit;
  const res = computeIntegrity(data);
  cache.set(data, res);
  return res;
}

function computeIntegrity(data: AppData): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const add = (
    level: IssueLevel,
    code: string,
    message: string,
    extra?: Omit<IntegrityIssue, 'level' | 'code' | 'message'>,
  ) => issues.push({ level, code, message, ...extra });
  const books = getBooks(data);
  const ctx = { acc: books.acc, txById: books.txById };
  const uniqueTxIds = books.txById.size === data.transactions.length;
  const has = (id?: string) => !!id && ctx.acc.has(id);

  const paidBy = new Map<string, number>();
  const byRef = new Map<string, number>();
  for (const t of data.transactions) {
    if (t.ref) byRef.set(t.ref, (byRef.get(t.ref) ?? 0) + 1);

    const journalized = uniqueTxIds ? books.entryByTxId.has(t.id) : !!journalizeTx(t, ctx);
    if (!journalized && !(t.type === 'opening' && isZero(t.amount || 0) && has(t.accountId)))
      add(
        'error',
        'not-journalized',
        `${TX_META[t.type]?.label ?? 'Transaksi'} ${t.ref} (${formatDate(t.date)}) tidak masuk buku karena ${whyNotJournalized(t, has)}.`,
        { txId: t.id, ref: t.ref },
      );

    if (PAYMENT_TYPES.has(t.type)) {
      const parent = t.parentId ? ctx.txById.get(t.parentId) : undefined;
      const wantParent = t.type === 'payable_pay' ? 'payable_new' : 'receivable_new';
      if (!parent || parent.type !== wantParent) {
        add(
          'error',
          'orphan-payment',
          `${TX_META[t.type]?.label ?? 'Transaksi'} ${t.ref} tidak terhubung ke ${t.type === 'payable_pay' ? 'hutang' : 'piutang'} yang valid.`,
          { txId: t.id, ref: t.ref },
        );
      } else {
        if (t.date < parent.date)
          add(
            'warn',
            'payment-before-origin',
            `${t.ref} bertanggal ${formatDate(t.date)}, sebelum ${parent.ref} dicatat (${formatDate(parent.date)}).`,
            { txId: t.id, ref: t.ref },
          );
        paidBy.set(parent.id, round2((paidBy.get(parent.id) ?? 0) + (t.amount || 0)));
      }
    }

    // Jurnal penutup manual: aplikasi menutup buku secara otomatis (virtual) di setiap laporan.
    if (t.type === 'journal' && t.lines?.length) {
      const subs = t.lines
        .filter((l) => (l.debit || 0) || (l.credit || 0))
        .map((l) => ctx.acc.get(l.accountId))
        .filter((a): a is Account => Boolean(a));
      const touchesSummary = subs.some((a) => a.subtype === 'income_summary');
      const plToRetained = subs.some((a) => a.type === 'revenue' || a.type === 'expense') && subs.some((a) => a.subtype === 'retained_earnings');
      if (touchesSummary || plToRetained)
        add(
          'warn',
          'manual-closing',
          `Jurnal ${t.ref} (${formatDate(t.date)}) tampak seperti jurnal penutup. Buku sudah ditutup otomatis di laporan; jurnal ini membuat laba rugi periode itu menjadi nol — sebaiknya dihapus.`,
          { txId: t.id, ref: t.ref },
        );
    }

    if (t.type === 'transfer' && t.accountId && t.accountId === t.toAccountId)
      add('warn', 'transfer-same-account', `Transfer ${t.ref} (${formatDate(t.date)}) memakai akun asal dan tujuan yang sama.`, { txId: t.id, ref: t.ref });
  }

  for (const [id, paid] of paidBy) {
    const o = ctx.txById.get(id)!;
    if (paid - o.amount > 0.005)
      add(
        'warn',
        'overpaid',
        `${o.type === 'payable_new' ? 'Hutang' : 'Piutang'} ${o.contact ?? ''} (${o.ref}) terbayar ${formatMoney(paid)}, melebihi pokok ${formatMoney(o.amount)}.`,
        { txId: o.id, ref: o.ref },
      );
  }
  for (const [ref, n] of byRef) if (n > 1) add('warn', 'duplicate-ref', `Nomor bukti ${ref} dipakai ${n} transaksi.`, { ref });

  const recent = new Map<string, Transaction>();
  let sortedByCreated = true;
  for (let i = 1; i < data.transactions.length; i++) {
    if (data.transactions[i].createdAt < data.transactions[i - 1].createdAt) {
      sortedByCreated = false;
      break;
    }
  }
  const byCreated = sortedByCreated ? data.transactions : [...data.transactions].sort((a, b) => a.createdAt - b.createdAt);
  const len = byCreated.length;
  for (let i = 0; i < len; i++) {
    const t = byCreated[i];
    if (t.type === 'opening' || t.type === 'journal') continue;
    const nearPrev = i > 0 && t.createdAt - byCreated[i - 1].createdAt < 60_000;
    const nearNext = i + 1 < len && byCreated[i + 1].createdAt - t.createdAt < 60_000;
    if (!nearPrev && !nearNext) continue;
    const key = `${t.type}|${t.date}|${t.time ?? ''}|${round2(t.amount || 0)}|${t.accountId ?? ''}|${t.toAccountId ?? ''}|${t.categoryId ?? ''}|${t.parentId ?? ''}|${(t.description ?? '').trim()}`;
    const prev = recent.get(key);
    if (prev && t.createdAt - prev.createdAt < 60_000)
      add('warn', 'possible-duplicate', `${t.ref} identik dengan ${prev.ref} dan disimpan hampir bersamaan — kemungkinan tercatat dua kali.`, { txId: t.id, ref: t.ref });
    recent.set(key, t);
  }

  for (const a of data.assets) {
    const meta = { assetId: a.id, ref: a.ref };
    if (!has(a.accountId)) add('error', 'asset-account', `Aset ${a.name} memakai kelompok akun yang sudah tidak ada.`, meta);
    if (a.funding === 'wallet' && a.paidFromAccountId && !has(a.paidFromAccountId))
      add('warn', 'asset-wallet', `Akun pembayaran aset ${a.name} sudah tidak ada — perolehan dicatat terhadap ekuitas saldo awal.`, meta);
    if (a.depreciable !== false && a.residualValue >= a.cost)
      add('warn', 'asset-residual', `Nilai sisa aset ${a.name} tidak di bawah harga perolehan, sehingga tidak disusutkan.`, meta);
    if (a.disposal && a.disposal.date < a.acquisitionDate)
      add('error', 'asset-disposal', `Tanggal pelepasan aset ${a.name} mendahului tanggal perolehan; pelepasan diabaikan.`, meta);
    else if (a.disposal && !has(a.disposal.accountId))
      add('warn', 'asset-disposal-account', `Akun penerimaan pelepasan aset ${a.name} sudah tidak ada — pelepasan tidak dicatat dan aset masih disusutkan.`, meta);
  }

  const goalIds = new Set((data.goals ?? []).map((g) => g.id));
  for (const bg of data.budgets) {
    if (bg.kind === 'debt') {
      if (bg.debtId) {
        const origin = ctx.txById.get(bg.debtId);
        if (!origin || origin.type !== 'payable_new')
          add('warn', 'budget-debt', `Anggaran pembayaran hutang (${formatMoney(bg.amount)}/bulan) mengacu ke catatan hutang yang sudah tidak ada.`);
      }
      continue;
    }
    if (bg.kind === 'goal') {
      if (!bg.goalId || !goalIds.has(bg.goalId))
        add('warn', 'budget-goal', `Anggaran kontribusi target (${formatMoney(bg.amount)}/bulan) mengacu ke target yang sudah tidak ada.`);
      continue;
    }
    if (bg.kind === 'group') {
      if (bg.group !== 'fixed' && bg.group !== 'flexible' && bg.group !== 'non_monthly')
        add('warn', 'budget-group', `Anggaran kelompok (${formatMoney(bg.amount)}/bulan) memakai kelompok yang tidak dikenal.`);
      continue;
    }
    if (bg.kind === 'income') {
      const acc = bg.categoryId ? ctx.acc.get(bg.categoryId) : undefined;
      if (!acc || acc.type !== 'revenue')
        add(
          'warn',
          'budget-account',
          acc
            ? `Anggaran pemasukan untuk "${acc.name}" (${acc.code}) bukan lagi berupa akun pendapatan.`
            : `Ada anggaran pemasukan (${formatMoney(bg.amount)}/bulan) yang mengacu ke kategori pendapatan yang sudah tidak ada.`,
        );
      continue;
    }
    const acc = bg.categoryId ? ctx.acc.get(bg.categoryId) : undefined;
    if (!acc || acc.type !== 'expense')
      add(
        'warn',
        'budget-account',
        acc
          ? `Anggaran untuk "${acc.name}" (${acc.code}) bukan lagi berupa akun beban.`
          : `Ada anggaran (${formatMoney(bg.amount)}/bulan) yang mengacu ke kategori beban yang sudah tidak ada.`,
      );
  }

  const itemById = new Map((data.stockItems ?? []).map((it) => [it.id, it]));
  const locById = new Map((data.stockLocations ?? []).map((l) => [l.id, l.name]));
  const skuSeen = new Set<string>();
  for (const it of data.stockItems ?? []) {
    if (!has(it.inventoryAccountId))
      add('error', 'stock-item-account', `Barang ${it.name} memakai akun persediaan yang sudah tidak ada.`, { stockItemId: it.id });
    const sku = (it.sku ?? '').trim().toLowerCase();
    if (sku) {
      if (skuSeen.has(sku)) add('warn', 'stock-sku-dup', `SKU “${it.sku}” dipakai lebih dari satu barang.`, { stockItemId: it.id });
      else skuSeen.add(sku);
    }
  }
  for (const m of data.stockMoves ?? []) {
    const meta = { stockMoveId: m.id, ref: m.ref };
    if (!itemById.has(m.itemId)) add('error', 'stock-orphan-move', `Mutasi stok ${m.ref} merujuk barang yang sudah tidak ada.`, meta);
    if (!locById.has(m.locationId)) add('warn', 'stock-location', `Mutasi ${m.ref} memakai lokasi yang tidak dikenal.`, meta);
    if (m.type === 'in' && !(Math.abs(m.unitCost ?? 0) > 0) && m.funding !== 'none')
      add('warn', 'stock-in-no-cost', `Masuk stok ${m.ref} tanpa harga satuan — tidak ada jurnal nilai.`, meta);
    if (m.type === 'transfer' && (!m.toLocationId || m.toLocationId === m.locationId))
      add('warn', 'stock-transfer-same', `Transfer ${m.ref} tidak memiliki lokasi tujuan yang berbeda.`, meta);
  }
  const snap = computeStock(data.stockMoves ?? []);
  for (const sf of snap.shortfalls) {
    const name = itemById.get(sf.itemId)?.name ?? sf.itemId;
    add(
      'error',
      'stock-negative',
      `Mutasi ${sf.ref} mengeluarkan ${sf.requested} ${name}, melebihi stok tersedia (${sf.available}; kurang ${sf.shortfall}).`,
      { stockMoveId: sf.moveId, stockItemId: sf.itemId, ref: sf.ref },
    );
  }
  for (const [itemId, st] of snap.byItem) {
    for (const [loc, q] of st.byLocation) {
      if (q < -0.005)
        add('warn', 'stock-loc-negative', `Stok ${itemById.get(itemId)?.name ?? itemId} di lokasi ${locById.get(loc) ?? loc} negatif (${q}).`, {
          stockItemId: itemId,
        });
    }
  }

  const byCode = new Map<string, string[]>();
  for (const a of data.accounts) {
    if (!SUBTYPE_META[a.subtype]) add('error', 'account-subtype', `Akun ${a.name} memiliki jenis yang tidak dikenal.`);
    let arr = byCode.get(a.code);
    if (!arr) byCode.set(a.code, (arr = []));
    arr.push(a.name);
  }
  for (const [code, names] of byCode)
    if (names.length > 1) add('warn', 'duplicate-code', `Kode akun ${code} dipakai oleh ${names.join(', ')}.`);

  let d = 0;
  let c = 0;
  for (const e of books.entries)
    for (const l of e.lines) {
      d += l.debit;
      c += l.credit;
    }
  if (!isZero(d - c)) add('error', 'unbalanced-books', `Total debit dan kredit buku besar berselisih ${formatMoney(round2(d - c))}.`);

  return issues.sort((x, y) => (x.level === y.level ? 0 : x.level === 'error' ? -1 : 1));
}
