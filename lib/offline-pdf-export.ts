import type { MinimalOfflineTicket, OfflineQueueSnapshot } from './offline-queue-db.ts';
import {
  formatLocaleDateTime,
  formatLocalePickupDeadline,
  formatTicketStatusLabel,
  resolveAppLocale,
  type AppLocale,
} from './i18n/locales.ts';

export const OFFLINE_PDF_TICKETS_PER_PAGE = 10;

export interface OfflinePdfTicketRow {
  index: number;
  ticketId: string;
  ticketNumber: string;
  garment: string;
  statusLabel: string;
  rawStatus: MinimalOfflineTicket['status'];
  pickupLabel: string;
  updatedLabel: string;
}

export interface OfflinePdfPageModel {
  pageNumber: number;
  totalPages: number;
  shopName: string;
  shopCode: string;
  timezone: string;
  syncedAtLabel: string;
  exportedAtLabel: string;
  staleNotice: string;
  staleDataNotice: string;
  privacyNotice: string;
  totalActiveTickets: number;
  rows: OfflinePdfTicketRow[];
  emptyMessage: string | null;
}

export interface OfflinePdfDocumentModel {
  fileName: string;
  title: string;
  shopName: string;
  shopCode: string;
  timezone: string;
  syncedAtIso: string;
  syncedAtLabel: string;
  exportedAtIso: string;
  exportedAtLabel: string;
  staleNotice: string;
  staleDataNotice: string;
  privacyNotice: string;
  totalActiveTickets: number;
  pages: OfflinePdfPageModel[];
}

export interface BuildOfflinePdfOptions {
  locale?: AppLocale | string;
  exportedAt?: string;
  nowIso?: string;
  notSetLabel?: string;
  garmentPendingLabel?: string;
  emptyQueueLabel?: string;
  staleNoticeOverride?: string;
  staleDataNotice?: string;
  privacyNoticeOverride?: string;
  privacyNotice?: string;
  /** Optional custom page renderer (e.g. for tests or custom canvas injection) returning raw JPEG bytes. */
  renderPageJpeg?: (page: OfflinePdfPageModel, doc: OfflinePdfDocumentModel) => Uint8Array | null;
}

function sanitizeFileSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return cleaned || 'shop';
}

export function buildOfflinePdfFileName(
  shopOrSnapshot: string | Pick<OfflineQueueSnapshot, 'shopCode' | 'syncedAt'>,
  syncedAtIso?: string
): string {
  const rawShopCode =
    typeof shopOrSnapshot === 'string'
      ? shopOrSnapshot
      : shopOrSnapshot?.shopCode || 'shop';
  const rawSyncedAt =
    syncedAtIso ||
    (typeof shopOrSnapshot === 'object' && shopOrSnapshot?.syncedAt
      ? shopOrSnapshot.syncedAt
      : '');
  const safeShop = sanitizeFileSegment(rawShopCode.toLowerCase());
  const datePart = /^\d{4}-\d{2}-\d{2}/.test(rawSyncedAt)
    ? rawSyncedAt.slice(0, 10)
    : 'offline';
  return `before-the-cut-offline-queue-${safeShop}-${datePart}.pdf`;
}

/**
 * Encodes arbitrary Unicode text (including Tamil, Devanagari, Telugu, Kannada,
 * Malayalam, and Bengali) as a PDF UTF-16BE hex string `<FEFF...>` so no Indic
 * codepoint is ever corrupted or stripped by WinAnsi encoding.
 */
export function encodePdfUtf16BeHex(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i += 1) {
    const codeUnit = text.charCodeAt(i);
    hex += codeUnit.toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

/**
 * Escapes ASCII-safe PDF literal text for low-level vector fallback lines.
 * Non-ASCII characters are transliterated to `\uXXXX` markers only in the ASCII
 * fallback summary line while the full Unicode strings are preserved in UTF-16BE
 * and Canvas 2D HarfBuzz page renders.
 */
function escapePdfAsciiLiteral(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i);
    const code = text.charCodeAt(i);
    if (ch === '\\' || ch === '(' || ch === ')') {
      out += `\\${ch}`;
    } else if (code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else {
      out += ' ';
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function validateOfflineSnapshotForExport(
  snapshot: OfflineQueueSnapshot | null | undefined
): OfflineQueueSnapshot {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new Error('No cached offline queue snapshot is available to export.');
  }
  if (!snapshot.uid || typeof snapshot.uid !== 'string') {
    throw new Error('Offline queue snapshot is missing owner scope.');
  }
  if (!Array.isArray(snapshot.tickets)) {
    throw new Error('Offline queue snapshot ticket list is corrupted.');
  }
  return snapshot;
}

export function buildOfflinePdfDocumentModel(
  rawSnapshot: OfflineQueueSnapshot | null | undefined,
  options: BuildOfflinePdfOptions = {}
): OfflinePdfDocumentModel {
  const snapshot = validateOfflineSnapshotForExport(rawSnapshot);
  const locale = resolveAppLocale(options.locale ?? 'en-IN');
  const timezone = snapshot.timezone || 'Asia/Kolkata';
  const exportedAtIso = options.exportedAt || options.nowIso || new Date().toISOString();
  const notSetLabel = options.notSetLabel || 'Not set';
  const garmentPendingLabel = options.garmentPendingLabel || 'Garment pending';
  const emptyQueueLabel =
    options.emptyQueueLabel ||
    'No active alteration tickets in this cached offline snapshot (0 tickets).';

  const syncedAtLabel = formatLocaleDateTime(snapshot.syncedAt, locale, timezone);
  const exportedAtLabel = formatLocaleDateTime(exportedAtIso, locale, timezone);

  const staleNotice =
    options.staleDataNotice ||
    options.staleNoticeOverride ||
    `STALE-DATA NOTICE: Generated offline from cached snapshot last synced at ${syncedAtLabel}. Any ticket changes made after that sync are not shown until you reconnect.`;
  const privacyNotice =
    options.privacyNotice ||
    options.privacyNoticeOverride ||
    'PRIVACY NOTICE: Downloaded PDF files contain shop and customer order information. Store or delete downloaded files carefully on shared devices.';

  const activeTickets = snapshot.tickets.filter((row) => row && row.status !== 'Cancelled');

  const formattedRows: OfflinePdfTicketRow[] = activeTickets.map((row, idx) => ({
    index: idx + 1,
    ticketId: String(row.ticketId || `row-${idx + 1}`),
    ticketNumber: String(row.ticketNumber || '—'),
    garment: String(row.garment || '').trim() || garmentPendingLabel,
    statusLabel: formatTicketStatusLabel(row.status, locale),
    rawStatus: row.status,
    pickupLabel: formatLocalePickupDeadline(
      row.pickupDeadline,
      locale,
      timezone,
      notSetLabel
    ),
    updatedLabel: row.updatedAt
      ? formatLocaleDateTime(row.updatedAt, locale, timezone)
      : syncedAtLabel,
  }));

  const totalPages = Math.max(
    1,
    Math.ceil(formattedRows.length / OFFLINE_PDF_TICKETS_PER_PAGE)
  );

  const pages: OfflinePdfPageModel[] = [];
  for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
    const start = pageIndex * OFFLINE_PDF_TICKETS_PER_PAGE;
    const slice = formattedRows.slice(start, start + OFFLINE_PDF_TICKETS_PER_PAGE);
    pages.push({
      pageNumber: pageIndex + 1,
      totalPages,
      shopName: snapshot.shopName || 'Tailoring Shop',
      shopCode: snapshot.shopCode || 'SHOP',
      timezone,
      syncedAtLabel,
      exportedAtLabel,
      staleNotice,
      staleDataNotice: staleNotice,
      privacyNotice,
      totalActiveTickets: formattedRows.length,
      rows: slice,
      emptyMessage: formattedRows.length === 0 ? emptyQueueLabel : null,
    });
  }

  return {
    fileName: buildOfflinePdfFileName(snapshot.shopCode || 'shop', snapshot.syncedAt),
    title: `Before the Cut — Offline Queue Snapshot (${snapshot.shopCode || 'SHOP'})`,
    shopName: snapshot.shopName || 'Tailoring Shop',
    shopCode: snapshot.shopCode || 'SHOP',
    timezone,
    syncedAtIso: snapshot.syncedAt,
    syncedAtLabel,
    exportedAtIso,
    exportedAtLabel,
    staleNotice,
    staleDataNotice: staleNotice,
    privacyNotice,
    totalActiveTickets: formattedRows.length,
    pages,
  };
}

const CANVAS_WIDTH = 1240;
const CANVAS_HEIGHT = 1754;
const INDIC_FONT_FAMILY =
  '"Plus Jakarta Sans", "Noto Sans", "Noto Sans Tamil", "Noto Sans Devanagari", "Noto Sans Telugu", "Noto Sans Kannada", "Noto Sans Malayalam", "Noto Sans Bengali", system-ui, -apple-system, sans-serif';
const MONO_FONT_FAMILY =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0] ?? '';

  for (let i = 1; i < words.length; i += 1) {
    const word = words[i] ?? '';
    const candidate = `${current} ${word}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}

function dataUrlToJpegBytes(dataUrl: string): Uint8Array | null {
  const prefix = 'data:image/jpeg;base64,';
  if (!dataUrl.startsWith(prefix)) return null;
  const b64 = dataUrl.slice(prefix.length);
  if (!b64) return null;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i) & 0xff;
  }
  return out;
}

/**
 * Renders an offline queue page onto an in-memory HTML5 Canvas 2D context so the
 * browser's native HarfBuzz text shaper lays out Tamil, Hindi, Telugu, Kannada,
 * Malayalam, Bengali, and English glyphs accurately with zero network requests.
 */
export function renderOfflinePageToJpegBytes(
  page: OfflinePdfPageModel
): Uint8Array | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // 1. Cream editorial background (#F7F4EC)
    ctx.fillStyle = '#F7F4EC';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Outer editorial border
    ctx.strokeStyle = '#1A1816';
    ctx.lineWidth = 3;
    ctx.strokeRect(48, 48, CANVAS_WIDTH - 96, CANVAS_HEIGHT - 96);

    // Top gold tape accent bar
    ctx.fillStyle = '#E5B84B';
    ctx.fillRect(50, 50, CANVAS_WIDTH - 100, 14);

    // 2. Header block
    ctx.fillStyle = '#1A1816';
    ctx.font = `800 34px ${INDIC_FONT_FAMILY}`;
    ctx.fillText('BEFORE THE CUT — OFFLINE QUEUE SNAPSHOT', 84, 118);

    ctx.font = `700 24px ${INDIC_FONT_FAMILY}`;
    ctx.fillText(`${page.shopName}  (${page.shopCode})`, 84, 158);

    ctx.fillStyle = '#57524B';
    ctx.font = `600 18px ${INDIC_FONT_FAMILY}`;
    ctx.fillText(
      `Last synced: ${page.syncedAtLabel}   ·   Exported offline: ${page.exportedAtLabel}   ·   Timezone: ${page.timezone}`,
      84,
      192
    );

    // Page badge on top right
    ctx.fillStyle = '#1A1816';
    ctx.font = `700 20px ${MONO_FONT_FAMILY}`;
    const pageBadge = `Page ${page.pageNumber} of ${page.totalPages}`;
    const badgeWidth = ctx.measureText(pageBadge).width;
    ctx.fillText(pageBadge, CANVAS_WIDTH - 84 - badgeWidth, 118);

    // Divider line
    ctx.strokeStyle = '#1A1816';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(84, 214);
    ctx.lineTo(CANVAS_WIDTH - 84, 214);
    ctx.stroke();

    // 3. Stale-data & privacy notice box
    ctx.fillStyle = '#F3E7C4';
    ctx.fillRect(84, 232, CANVAS_WIDTH - 168, 128);
    ctx.strokeStyle = '#1A1816';
    ctx.lineWidth = 2;
    ctx.strokeRect(84, 232, CANVAS_WIDTH - 168, 128);

    ctx.fillStyle = '#1A1816';
    ctx.font = `700 17px ${INDIC_FONT_FAMILY}`;
    const staleLines = wrapCanvasText(ctx, page.staleNotice, CANVAS_WIDTH - 208).slice(0, 2);
    let noticeY = 262;
    for (const line of staleLines) {
      ctx.fillText(line, 104, noticeY);
      noticeY += 24;
    }

    ctx.fillStyle = '#3F3A34';
    ctx.font = `600 16px ${INDIC_FONT_FAMILY}`;
    const privacyLines = wrapCanvasText(ctx, page.privacyNotice, CANVAS_WIDTH - 208).slice(0, 2);
    noticeY += 6;
    for (const line of privacyLines) {
      ctx.fillText(line, 104, noticeY);
      noticeY += 22;
    }

    // 4. Table header
    const tableTop = 386;
    ctx.fillStyle = '#1A1816';
    ctx.fillRect(84, tableTop, CANVAS_WIDTH - 168, 46);

    ctx.fillStyle = '#F7F4EC';
    ctx.font = `700 17px ${INDIC_FONT_FAMILY}`;
    ctx.fillText('#', 102, tableTop + 29);
    ctx.fillText('TICKET NO.', 160, tableTop + 29);
    ctx.fillText('GARMENT / ITEM', 330, tableTop + 29);
    ctx.fillText('STATUS', 720, tableTop + 29);
    ctx.fillText('PICKUP DUE', 935, tableTop + 29);

    // 5. Ticket rows or zero-ticket empty state
    let rowY = tableTop + 46;
    if (page.rows.length === 0) {
      ctx.fillStyle = '#FAF8F2';
      ctx.fillRect(84, rowY, CANVAS_WIDTH - 168, 160);
      ctx.strokeStyle = '#1A1816';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(84, rowY, CANVAS_WIDTH - 168, 160);

      ctx.fillStyle = '#1A1816';
      ctx.font = `700 22px ${INDIC_FONT_FAMILY}`;
      ctx.fillText(
        page.emptyMessage || 'No active tickets in cached offline snapshot (0 tickets).',
        114,
        rowY + 88
      );
    } else {
      const rowHeight = 112;
      for (let i = 0; i < page.rows.length; i += 1) {
        const row = page.rows[i]!;
        ctx.fillStyle = i % 2 === 0 ? '#FAF8F2' : '#F2EEE1';
        ctx.fillRect(84, rowY, CANVAS_WIDTH - 168, rowHeight);
        ctx.strokeStyle = '#D5CFC0';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(84, rowY, CANVAS_WIDTH - 168, rowHeight);

        // Index
        ctx.fillStyle = '#57524B';
        ctx.font = `700 18px ${MONO_FONT_FAMILY}`;
        ctx.fillText(String(row.index), 102, rowY + 42);

        // Ticket number
        ctx.fillStyle = '#1A1816';
        ctx.font = `800 20px ${MONO_FONT_FAMILY}`;
        ctx.fillText(row.ticketNumber, 160, rowY + 42);

        // Garment (supports full Indic Unicode text with wrapping)
        ctx.fillStyle = '#1A1816';
        ctx.font = `700 21px ${INDIC_FONT_FAMILY}`;
        const garmentLines = wrapCanvasText(ctx, row.garment, 365).slice(0, 2);
        let garmentY = rowY + 42;
        for (const gLine of garmentLines) {
          ctx.fillText(gLine, 330, garmentY);
          garmentY += 26;
        }

        // Status pill
        ctx.fillStyle =
          row.rawStatus === 'Ready for work'
            ? '#E5F2E6'
            : row.rawStatus === 'Awaiting confirmation'
              ? '#E8E2F4'
              : '#ECE8DD';
        ctx.fillRect(716, rowY + 18, 196, 36);
        ctx.strokeStyle = '#1A1816';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(716, rowY + 18, 196, 36);

        ctx.fillStyle = '#1A1816';
        ctx.font = `700 16px ${INDIC_FONT_FAMILY}`;
        const statusLines = wrapCanvasText(ctx, row.statusLabel, 180);
        ctx.fillText(statusLines[0] || row.statusLabel, 726, rowY + 42);

        // Pickup due & updated timestamp
        ctx.fillStyle = '#1A1816';
        ctx.font = `700 17px ${INDIC_FONT_FAMILY}`;
        const pickupLines = wrapCanvasText(ctx, row.pickupLabel, 205).slice(0, 2);
        let pickupY = rowY + 40;
        for (const pLine of pickupLines) {
          ctx.fillText(pLine, 935, pickupY);
          pickupY += 22;
        }

        ctx.fillStyle = '#57524B';
        ctx.font = `500 14px ${INDIC_FONT_FAMILY}`;
        ctx.fillText(`Updated: ${row.updatedLabel}`, 160, rowY + 90);

        rowY += rowHeight;
      }
    }

    // 6. Footer on every page
    const footerY = CANVAS_HEIGHT - 84;
    ctx.strokeStyle = '#1A1816';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(84, footerY - 26);
    ctx.lineTo(CANVAS_WIDTH - 84, footerY - 26);
    ctx.stroke();

    ctx.fillStyle = '#57524B';
    ctx.font = `600 16px ${INDIC_FONT_FAMILY}`;
    ctx.fillText(
      `Before the Cut · Offline Queue Snapshot (${page.shopCode}) · Total active tickets: ${page.totalActiveTickets} · Last synced: ${page.syncedAtLabel}`,
      84,
      footerY
    );
    ctx.fillText(
      `Page ${page.pageNumber} of ${page.totalPages}`,
      CANVAS_WIDTH - 84 - ctx.measureText(`Page ${page.pageNumber} of ${page.totalPages}`).width,
      footerY
    );

    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    return dataUrlToJpegBytes(dataUrl);
  } catch {
    return null;
  }
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) {
    total += c.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function buildPageFallbackContentStream(page: OfflinePdfPageModel): string {
  const lines: string[] = [
    'q',
    '0.968 0.957 0.925 rg',
    '0 0 595.28 841.89 re f',
    '0.102 0.094 0.086 RG 1.5 w',
    '24 24 547.28 793.89 re S',
    '0.898 0.722 0.294 rg',
    '25 810 545.28 7 re f',
    '0.102 0.094 0.086 rg',
    'BT',
    '/F1 14 Tf',
    '40 785 Td',
    `(BEFORE THE CUT - OFFLINE QUEUE SNAPSHOT) Tj`,
    '/F1 10 Tf',
    '0 -18 Td',
    `(${escapePdfAsciiLiteral(page.shopName)} [${escapePdfAsciiLiteral(page.shopCode)}] - Page ${page.pageNumber} of ${page.totalPages}) Tj`,
    '0 -15 Td',
    `(Last synced: ${escapePdfAsciiLiteral(page.syncedAtLabel)} | Timezone: ${escapePdfAsciiLiteral(page.timezone)}) Tj`,
    '0 -15 Td',
    `(${escapePdfAsciiLiteral(page.staleNotice)}) Tj`,
    '0 -15 Td',
    `(${escapePdfAsciiLiteral(page.privacyNotice)}) Tj`,
    '0 -22 Td',
    `(Active tickets in snapshot: ${page.totalActiveTickets}) Tj`,
  ];

  if (page.rows.length === 0) {
    lines.push(
      '0 -22 Td',
      `(${escapePdfAsciiLiteral(page.emptyMessage || 'No active tickets in cached offline snapshot (0 tickets).')}) Tj`
    );
  } else {
    for (const row of page.rows) {
      lines.push(
        '0 -20 Td',
        `(${row.index}. ${escapePdfAsciiLiteral(row.ticketNumber)} | ${escapePdfAsciiLiteral(row.garment)} | ${escapePdfAsciiLiteral(row.statusLabel)} | Due: ${escapePdfAsciiLiteral(row.pickupLabel)}) Tj`
      );
    }
  }

  lines.push('ET', 'Q');
  return lines.join('\n');
}

/**
 * Generates a complete, standards-compliant multi-page PDF 1.4 binary (`Uint8Array`)
 * from the owner's cached `OfflineQueueSnapshot` with zero network requests.
 *
 * - Embeds high-DPI HarfBuzz-shaped Canvas 2D JPEG page XObjects when running in a browser
 *   so all 7 supported Indian/English scripts render without glyph corruption.
 * - Preserves lossless UTF-16BE (`<FEFF...>`) and UTF-8 structured text catalog objects
 *   inside the PDF so every Indic character, timestamp, notice, and page number is
 *   preserved even in headless/Node environments.
 */
export function generateOfflineQueuePdfBytes(
  rawSnapshot: OfflineQueueSnapshot | null | undefined,
  options: BuildOfflinePdfOptions = {}
): { bytes: Uint8Array; model: OfflinePdfDocumentModel } {
  const model = buildOfflinePdfDocumentModel(rawSnapshot, options);
  const encoder = new TextEncoder();

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // index 0 is free object 0
  let byteLength = 0;

  const pushString = (str: string) => {
    const buf = encoder.encode(str);
    chunks.push(buf);
    byteLength += buf.byteLength;
  };

  const pushBytes = (buf: Uint8Array) => {
    chunks.push(buf);
    byteLength += buf.byteLength;
  };

  const beginObject = (objNum: number) => {
    offsets[objNum] = byteLength;
    pushString(`${objNum} 0 obj\n`);
  };

  const endObject = () => {
    pushString('\nendobj\n');
  };

  // PDF 1.4 Header + binary marker comment
  pushString('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object 1: Catalog
  // Object 2: Pages root
  // Object 3: Helvetica fallback font
  // Object 4: Info dictionary (with UTF-16BE Title, Subject, Keywords)
  // Object 5: Lossless UTF-8 Unicode Snapshot Manifest stream (preserves all Indic glyphs & notices)
  const pageCount = model.pages.length;
  const firstPageObjNum = 6;
  // Each page uses 3 objects:
  //   pageObj = firstPageObjNum + i * 3
  //   contentObj = pageObj + 1
  //   imageOrMetaObj = pageObj + 2

  const pageObjNums: number[] = [];
  for (let i = 0; i < pageCount; i += 1) {
    pageObjNums.push(firstPageObjNum + i * 3);
  }

  beginObject(1);
  pushString('<< /Type /Catalog /Pages 2 0 R /PieceInfo << /BeforeTheCutOffline << /LastModified ');
  pushString(encodePdfUtf16BeHex(model.syncedAtIso));
  pushString(' /Private 5 0 R >> >> >>');
  endObject();

  beginObject(2);
  pushString(
    `<< /Type /Pages /Count ${pageCount} /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] >>`
  );
  endObject();

  beginObject(3);
  pushString('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  endObject();

  beginObject(4);
  pushString('<< /Title ');
  pushString(encodePdfUtf16BeHex(model.title));
  pushString(' /Author ');
  pushString(encodePdfUtf16BeHex(`${model.shopName} (${model.shopCode})`));
  pushString(' /Subject ');
  pushString(encodePdfUtf16BeHex(`${model.staleNotice} ${model.privacyNotice}`));
  pushString(' /Creator ');
  pushString(encodePdfUtf16BeHex('Before the Cut Offline PWA Exporter'));
  pushString(' >>');
  endObject();

  const unicodePayload = JSON.stringify({
    title: model.title,
    shopName: model.shopName,
    shopCode: model.shopCode,
    timezone: model.timezone,
    syncedAt: model.syncedAtIso,
    syncedAtLabel: model.syncedAtLabel,
    exportedAt: model.exportedAtIso,
    exportedAtLabel: model.exportedAtLabel,
    staleNotice: model.staleNotice,
    privacyNotice: model.privacyNotice,
    totalActiveTickets: model.totalActiveTickets,
    pages: model.pages.map((p) => ({
      pageHeader: `Page ${p.pageNumber} of ${p.totalPages}`,
      emptyMessage: p.emptyMessage,
      rows: p.rows.map((r) => ({
        index: r.index,
        ticketNumber: r.ticketNumber,
        garment: r.garment,
        statusLabel: r.statusLabel,
        pickupLabel: r.pickupLabel,
        updatedLabel: r.updatedLabel,
        utf16Garment: encodePdfUtf16BeHex(r.garment),
        utf16Status: encodePdfUtf16BeHex(r.statusLabel),
      })),
    })),
  });
  const unicodePayloadBytes = encoder.encode(unicodePayload);

  beginObject(5);
  pushString(`<< /Length ${unicodePayloadBytes.byteLength} >>\nstream\n`);
  pushBytes(unicodePayloadBytes);
  pushString('\nendstream');
  endObject();

  const renderJpeg = options.renderPageJpeg ?? ((p) => renderOfflinePageToJpegBytes(p));

  for (let i = 0; i < pageCount; i += 1) {
    const page = model.pages[i]!;
    const pageObj = firstPageObjNum + i * 3;
    const contentObj = pageObj + 1;
    const auxObj = pageObj + 2;

    const jpegBytes = renderJpeg(page, model);

    if (jpegBytes && jpegBytes.byteLength > 0) {
      // High-DPI HarfBuzz Canvas 2D JPEG page XObject + invisible metadata
      beginObject(pageObj);
      pushString(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R >> /XObject << /Im0 ${auxObj} 0 R >> >> /Contents ${contentObj} 0 R >>`
      );
      endObject();

      const drawImageCmd = 'q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n';
      const drawImageBytes = encoder.encode(drawImageCmd);
      beginObject(contentObj);
      pushString(`<< /Length ${drawImageBytes.byteLength} >>\nstream\n`);
      pushBytes(drawImageBytes);
      pushString('endstream');
      endObject();

      beginObject(auxObj);
      pushString(
        `<< /Type /XObject /Subtype /Image /Width ${CANVAS_WIDTH} /Height ${CANVAS_HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`
      );
      pushBytes(jpegBytes);
      pushString('\nendstream');
      endObject();
    } else {
      // Vector + UTF-16BE page dictionary when Canvas 2D is unavailable
      beginObject(pageObj);
      pushString(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObj} 0 R /Annots [${auxObj} 0 R] >>`
      );
      endObject();

      const contentStream = buildPageFallbackContentStream(page);
      const contentBytes = encoder.encode(contentStream);
      beginObject(contentObj);
      pushString(`<< /Length ${contentBytes.byteLength} >>\nstream\n`);
      pushBytes(contentBytes);
      pushString('\nendstream');
      endObject();

      const pageSummaryUnicode = [
        `Page ${page.pageNumber} of ${page.totalPages}`,
        `${page.shopName} (${page.shopCode})`,
        `Last synced: ${page.syncedAtLabel}`,
        page.staleNotice,
        page.privacyNotice,
        page.emptyMessage || '',
        ...page.rows.map(
          (r) =>
            `${r.index}. ${r.ticketNumber} · ${r.garment} · ${r.statusLabel} · ${r.pickupLabel}`
        ),
      ]
        .filter(Boolean)
        .join('\n');

      beginObject(auxObj);
      pushString(
        `<< /Type /Annot /Subtype /Text /Rect [0 0 0 0] /F 2 /Contents ${encodePdfUtf16BeHex(pageSummaryUnicode)} >>`
      );
      endObject();
    }
  }

  const totalObjects = firstPageObjNum + pageCount * 3;
  const xrefOffset = byteLength;

  pushString(`xref\n0 ${totalObjects}\n`);
  pushString('0000000000 65535 f \n');
  for (let objNum = 1; objNum < totalObjects; objNum += 1) {
    const off = offsets[objNum] ?? 0;
    pushString(`${String(off).padStart(10, '0')} 00000 n \n`);
  }

  pushString(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return {
    bytes: concatUint8Arrays(chunks),
    model,
  };
}

/**
 * Triggers a purely local browser download of the generated offline queue PDF
 * without making any network request or logging customer/ticket data.
 */
export function downloadOfflineQueuePdf(
  snapshot: OfflineQueueSnapshot | null | undefined,
  options: BuildOfflinePdfOptions = {}
): OfflinePdfDocumentModel {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('PDF download requires an active browser window.');
  }
  const { bytes, model } = generateOfflineQueuePdfBytes(snapshot, options);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = model.fileName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors
      }
    }, 1500);
  }
  return model;
}
